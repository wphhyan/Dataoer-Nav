import test from 'node:test';
import assert from 'node:assert/strict';
import { loadTsModule } from './_helpers/loadTs.mjs';

const { smartResults, parseSmartQuery, validatedAIQuery, storedRules, visitCount } = await loadTsModule('src/utils/smartNavigation.ts');
const day = 86400000;
const now = 120 * day;
const links = [
  { id: 'a', categoryId: 'dev', title: 'React Docs', pinned: true, tags: ['AI'], url: 'https://docs.github.com', createdAt: now - 7 * day },
  { id: 'b', categoryId: 'sub', title: 'React Info', url: 'https://github.com', createdAt: now },
  { id: 'c', categoryId: 'other', title: 'Other', url: 'https://badgithub.com', createdAt: 1 },
  { id: 'd', categoryId: 'other', title: 'Mirror', url: 'https://docs.github.com', createdAt: 1 },
];
const ctx = { now, categories: [{ id:'dev', name:'开发' }, { id:'sub', parentId:'dev', name:'前端' }],
  counts: { a: 1, b: 5, d: -4 }, visits: { a: 30 * day, b: 31 * day },
  ignored: new Set(['b']), health: { a: { state:'dead' }, b: { state:'dead' } }, includeTags: true, pinyin: false };
const ids = (q, scope = links) => smartResults(scope, q, ctx).map(l => l.id);

test('combined filters preserve text and respect nested categories and DNS boundaries', () => {
  assert.deepEqual(ids('@开发 domain:github.com added:7d'), ['b', 'a']);
  assert.deepEqual(ids('react #ai is:pinned'), ['a']);
  assert.deepEqual(ids('@开发 is:untagged'), ['b']);
  assert.deepEqual(ids('domain:github.com'), ['a','b','d']);
  assert.equal(parseSmartQuery('is:other user@example.org').text, 'is:other user@example.org');
});
test('inactive requires known visit, ignored failures and invalid counters excluded', () => {
  assert.deepEqual(ids('is:inactive'), ['a']);
  assert.deepEqual(ids('is:dead'), ['a']);
  assert.deepEqual(ids('is:frequent'), ['b','a']);
  assert.equal(visitCount(null,'a'), 0);
  assert.equal(visitCount({a:'3'},'a'), 0);
});
test('duplicate detection stays inside scope, independent of filter order', () => {
  assert.deepEqual(ids('is:pinned is:duplicate'), ['a']);
  assert.deepEqual(ids('is:duplicate is:pinned'), ['a']);
  assert.deepEqual(ids('is:duplicate', links.slice(0,3)), []);
});
test('saved rules are bounded and reject common sensitive patterns and invalid data', () => {
  assert.deepEqual(storedRules(['#a', '#a', null, 'https://test', 'a@b', 'token=xyz', '@开发', 'c'], 2), ['#a','@开发']);
  assert.deepEqual(storedRules({}, 10), []);
});
test('AI output only permits supported filter tokens', () => {
  assert.equal(validatedAIQuery(' #AI added:7d domain:github.com '), '#AI added:7d domain:github.com');
  for (const invalid of ['delete all', 'is:delete', 'added:0d', 'domain:https://example.org', 'is:pinned\nsecret']) {
    assert.equal(validatedAIQuery(invalid), '');
  }
});

test('tag filters respect opt-in and quoted phrases are preserved', () => {
  for (const q of ['#ai', 'is:untagged']) assert.deepEqual(smartResults(links, q, { ...ctx, includeTags: false }), []);
  assert.deepEqual(parseSmartQuery('"find #ai here" @开发'), {text:'"find #ai here"', filters:['@开发']});
});
