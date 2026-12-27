import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { backup } from '../scripts/nas-backup.mjs';
import { loadTsModule } from './_helpers/loadTs.mjs';

const { parseDates, validDay, dayKey, daysLeft, localService, serviceRows } = await loadTsModule('src/utils/services.ts');

test('reminders use local dates with calendar arithmetic, including leap days and DST', () => {
  assert.equal(dayKey(new Date(2028, 1, 29, 23, 59)), '2028-02-29');
  assert.equal(validDay('2027-02-29'), false);
  assert.equal(daysLeft('2028-03-01', '2028-02-29'), 1);
  assert.equal(daysLeft('2026-03-31', '2026-03-01'), 30);
  assert.equal(daysLeft('2026-03-01', '2026-03-02'), -1);
  assert.equal(daysLeft('', '2026-03-01'), Infinity);
  assert.deepEqual(parseDates({ a: '', b: '2026-04-31', c: 7, d:'2026-01-01' }), {a:'', d:'2026-01-01'});
});
test('local and multi-route services are automatic, private and hidden never appear', () => {
  const item = (id, overrides = {}) => ({id, title:id, url:'https://example.org', categoryId:'a', ...overrides});
  const links = [item('other'),item('private',{categoryId:'__private__'}),item('hidden',{hidden:true}),
    item('nas',{url:'http://nas.lan:5000'}),item('route',{routes:[{url:'http://nas.local'}]}),item('manual')];
  const rows = serviceRows(links, {private:'',hidden:'',manual:'2026-01-02'}, '2026-01-01');
  assert.deepEqual(rows.map(r=>r.link.id), ['manual','nas','route']);
  assert.equal(rows[0].remaining, 1);
  assert.equal(rows[1].local, true);
});
test('internal destinations do not receive public check controls', () => {
  for (const host of ['127.0.0.1','[::1]','[fd00::3]','nas','router.local.','box.home.arpa','node.ts.net','192.168.1.2','100.64.0.3']) {
    assert.equal(localService('https://'+host), true, host);
  }
  assert.equal(localService('https://example.org'), false);
});
async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(),'nav-nas-'));
  t.after(() => rm(root, { recursive:true, force:true }));
  const env = { NAV_ORIGIN:'https://nav.example.org', NAV_PASSWORD_FILE:join(root,'secret'), NAV_BACKUP_DIR:join(root,'out') };
  await writeFile(env.NAV_PASSWORD_FILE, 'fixture-only\n');
  return env;
}
const data = { meta:{deviceId:'test'}, links: Array.from({length: 501}, (_,i)=>({id:String(i),categoryId:'cat',title:'Tool '+i,url:'https://example.org/'+i})),
  categories:[{id:'cat', name:'Tools'}], privateVault:'ciphertext', aiConfig:{apiKey:'excluded'} };
test('NAS snapshots use authenticated GET, keep over 500 entries, omit AI credentials and never replace earlier files', async t => {
  const env = await fixture(t);
  const request = async (url, options) => {
    assert.equal(options.redirect,'error');
    assert.equal(options.headers['X-Sync-Password'],'fixture-only');
    assert.equal(options.method,undefined);
    assert.ok(['https://nav.example.org/api/v1/sync?action=whoami','https://nav.example.org/api/v1/sync'].includes(url));
    return Response.json(url.endsWith('whoami') ? {success:true,canWrite:true} : {success:true,data});
  };
  const first = await backup(env,request);
  const next = await backup(env,request);
  assert.notEqual(first.name,next.name);
  const file = join(env.NAV_BACKUP_DIR,first.name);
  assert.equal((await stat(file)).mode & 0o077,0);
  const json = await readFile(file,'utf8');
  assert.doesNotMatch(json,/fixture-only|excluded|aiConfig/);
  assert.equal(JSON.parse(json).links.length,501);
  assert.equal(JSON.parse(json).privateVault,'ciphertext');
  assert.equal((await readdir(env.NAV_BACKUP_DIR)).length,2);
});
test('NAS backup fails closed on HTTP, public fallback, no data or denied access', async t => {
  const env = await fixture(t);
  let calls = 0;
  await assert.rejects(backup({...env,NAV_ORIGIN:'http://nav.example.org'},async()=>{calls++}));
  assert.equal(calls,0);
  for (const body of [{success:false}, {success:true,canWrite:false}, {success:true,canWrite:true,data:null},
    {success:true,canWrite:true,data:{...data,meta:{deviceId:''}}}, {success:true,canWrite:true,data:{...data,links:[]}}]) {
    await assert.rejects(backup(env,async()=>Response.json(body)));
  }
  await assert.rejects(readdir(env.NAV_BACKUP_DIR), {code:'ENOENT'});
});

test('NAS snapshot reopens through the app parser with private folders protected', async t => {
  const {parseBackup} = await loadTsModule('src/utils/parseBackup.ts');
  const env = await fixture(t);
  const source = {...data, categories: [...data.categories, {id:'parent',name:'Hidden',hidden:true},
    {id:'nested',name:'Services',parentId:'parent'}],
    links:[...data.links,{id:'nas',title:'NAS',categoryId:'nested',url:'https://nas.example/',note:'local note',
      routes:[{id:'route',name:'LAN',url:'http://nas.lan/'}]}]};
  const saved = await backup(env,async url => Response.json(url.endsWith('whoami')
    ? {success:true,canWrite:true} : {success:true,data:source}));
  const parsed = parseBackup(await readFile(join(env.NAV_BACKUP_DIR,saved.name),'utf8'));
  assert.equal(parsed.links.length,502);
  assert.equal(parsed.links[0].hidden,false);
  assert.equal(parsed.links.at(-1).hidden,true);
  assert.equal(parsed.links.at(-1).routes[0].name,'LAN');
  assert.equal(parsed.links.at(-1).note,'local note');
  assert.equal(parsed.aiConfig,undefined);
  assert.equal(parsed.privateVault,undefined);
});
