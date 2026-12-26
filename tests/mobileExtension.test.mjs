import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadTsModule } from './_helpers/loadTs.mjs';
import { cleanAddress, markdown, siteBase, storedSites, targetUrl } from '../extension/links.js';

const { swipeTarget } = await loadTsModule('src/utils/mobile.ts');
const { normalizeSiteSettings } = await loadTsModule('src/hooks/useConfig.ts');
const { captureCategory } = await loadTsModule('src/utils/capture.ts');

test('mobile swipe only accepts deliberate horizontal movements within the workspace list', () => {
  const ids = ['all','a','b'];
  assert.equal(swipeTarget(ids, 'a', -110, 12, 230), 'b');
  assert.equal(swipeTarget(ids, 'a', 110, 0, 240), 'all');
  for (const [id,x,y,time] of [['b',-100,0,50], ['all',100,0,50], ['a',80,35,120], ['a',30,0,100], ['a',100,0,600], ['gone',-120,0,200]]) {
    assert.equal(swipeTarget(ids,id,x,y,time), undefined);
  }
});

test('mobile column overrides are independent and dialog backdrop requires explicit true', () => {
  for (const value of [undefined, -1, 2.5, '3', 4]) assert.equal(normalizeSiteSettings({ mobileColumns:value }).mobileColumns, 0);
  for (const value of [1,2,3]) assert.equal(normalizeSiteSettings({ mobileColumns:value }).mobileColumns, value);
  for (const value of [true,false,'true','false',undefined]) assert.equal(normalizeSiteSettings({closeOnBackdrop:value}).closeOnBackdrop,value === true);
});

test('capture ignores deleted, private, hidden and out-of-workspace categories', () => {
  const cats = [{id:'a'}, {id:'b'}, {id:'secret'}, {id:'__private__'}, {id:'hidden',hidden:true}];
  const hidden = new Set(['secret']);
  assert.equal(captureCategory(cats,hidden,'b'),'b');
  for (const id of ['gone','secret','hidden','__private__']) assert.equal(captureCategory(cats,hidden,id),'a');
  assert.equal(captureCategory(cats.slice(2),hidden,'secret'),undefined);
});

test('extension removes common tracking and auth fields without changing normal queries or anchors', () => {
  const url = 'https://example.org/path?UTM_source=x&tag=a%20b&tag=2&access_token=x&%61pi_key=y&fbclid=x&code=3#part';
  assert.equal(cleanAddress(url),'https://example.org/path?tag=a%20b&tag=2#part');
  assert.equal(cleanAddress('https://a.test/#/page?jwt=a&id=9'),'https://a.test/#/page?id=9');
  assert.equal(cleanAddress('https://a.test/#access_token=x&refresh_token=y'),'https://a.test/');
  for (const value of ['javascript:alert(1)','file:///tmp','https://user:pw@example.org','chrome://settings','https://a.test/#nav_capture=1&add_url=xxx']) {
    assert.throws(() => cleanAddress(value));
  }
});

test('extension keeps capture fields in the fragment and escapes Markdown labels', () => {
  const tab = { url: 'https://example.org/article?x=3&token=secret#top', title: 'A [B]\nC' };
  const target = new URL(targetUrl('https://nav.test/base/?key=a', tab));
  assert.equal(target.pathname,'/base/');
  assert.equal(target.search,'');
  assert.equal(target.href.includes('secret'), false);
  const params = new URLSearchParams(target.hash.slice(1));
  assert.equal(params.get('add_url'),'https://example.org/article?x=3#top');
  assert.equal(params.get('add_title'),tab.title);
  assert.equal(markdown(tab),'[A \\[B\\] C](<https://example.org/article?x=3#top>)');
});

test('extension accepts legacy site storage, removes duplicates and rejects embedded credentials', () => {
  assert.deepEqual(storedSites({siteUrl:'https://one.test/',sites:['https://two.test/a','https://one.test','blah']}), ['https://one.test','https://two.test/a']);
  assert.throws(()=>siteBase('https://user:pw@example.org'));
});

test('extension translations and manifest agree and there is no persistent site access', () => {
  const read = name => JSON.parse(readFileSync(new URL('../extension/'+name, import.meta.url),'utf8'));
  const manifest=read('manifest.json');
  const english=read('_locales/en/messages.json');
  const chinese=read('_locales/zh_CN/messages.json');
  assert.deepEqual(Object.keys(english).sort(), Object.keys(chinese).sort());
  for(const [,key] of JSON.stringify(manifest).matchAll(/__MSG_(\w+)__/g)) assert.ok(english[key].message);
  assert.equal(manifest.host_permissions, undefined);
  assert.ok(!manifest.permissions.includes('clipboardRead'));
});

test('extension command and context menu use the selected site and close the temporary clipboard document', async () => {
  const listeners = {};
  const record = key => ({ addListener(fn) { listeners[key] = fn; } });
  const events = [];
  const nativeTimer = globalThis.setTimeout;
  const mock = {
    runtime: {
      onInstalled: record('installed'),
      sendMessage: async msg => { events.push(msg); return true; },
      getURL: path => 'chrome-extension://test/' + path
    },
    i18n: { getMessage: key => key },
    commands: { onCommand: record('command') },
    tabs: { create: async tab => events.push(tab) },
    storage: { local: { get: async () => ({ siteUrl:'https://selected.test', sites:['https://other.test'] }) } },
    contextMenus: {
      onClicked: record('menu'),
      removeAll: fn => fn(),
      create: item => events.push(item.id)
    },
    offscreen: { createDocument: async () => events.push('open'), closeDocument: async () => events.push('close') },
    action: { setBadgeText: async () => {} }
  };
  try {
    globalThis.chrome = mock;
    globalThis.setTimeout = (fn, delay, ...args) => nativeTimer(fn,delay,...args).unref();
    await import('../extension/background.js');
    listeners.installed();
    const tab = { title:'Notes', url:'https://example.org/page?utm_medium=email&x=2' };
    await listeners.command('capture',tab);
    listeners.menu({ menuItemId: 'copy-markdown' },tab);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(events[0],'copy-markdown');
    assert.equal(events[1].url,targetUrl('https://selected.test',tab));
    assert.deepEqual(events.slice(2),['open',{type:'copy',text:'[Notes](<https://example.org/page?x=2>)'},'close']);
  } finally {
    delete globalThis.chrome;
    globalThis.setTimeout = nativeTimer;
  }
});
