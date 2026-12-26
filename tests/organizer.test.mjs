import test from 'node:test';
import assert from 'node:assert/strict';
import { loadTsModule } from './_helpers/loadTs.mjs';

const { planTags, planMove, filterOrganizer } = await loadTsModule('src/utils/organizer.ts');
const { mergeDuplicateLinksByGroups, getDuplicateLinkGroups } = await loadTsModule('src/utils/linkMerge.ts');
const link = (id, path = '', fields = {}) => ({
  id, title: id, categoryId: 'public', url: 'https://example.org/a' + path, ...fields
});
const ids = new Set(['a', 'b']);
const hidden = new Set(['secret']);

test('organizer tag operations retain unselected bookmarks and count actual changes', () => {
  const links = [link('a', '', { tags: ['Work', 'todo', 'keep'] }), link('b'), link('c')];
  const rename = planTags(links, ids, 'rename', '#work，TODO', 'keep');
  assert.equal(rename.changed, 1);
  assert.equal(rename.unchanged, 1);
  assert.deepEqual(rename.next[0].tags, ['keep']);
  assert.equal(rename.next[2], links[2]);
  assert.deepEqual(planTags(links, ids, 'remove', 'work').next[0].tags, ['todo', 'keep']);
  assert.deepEqual(planTags(links, ids, 'replace', 'My topic, my topic').next[0].tags, ['My topic']);
  assert.deepEqual(planTags(links, ids, 'add', 'work,extra').next[0].tags, ['Work', 'todo', 'keep', 'extra']);
  assert.deepEqual(links[0].tags, ['Work', 'todo', 'keep']);
});

test('tag overflow skips the entire bookmark and rejects oversized input', () => {
  const tags = Array.from({ length: 19 }, (_, i) => String(i));
  const links = [link('a', '', { tags }), link('b')];
  const plan = planTags(links, ids, 'add', 'x,y');
  assert.equal(plan.full, 1);
  assert.equal(plan.changed, 1);
  assert.equal(plan.next[0], links[0]);
  for (const input of ['x'.repeat(25), [...tags, 'x', 'y'].join(',')]) {
    assert.equal(planTags(links, ids, 'replace', input).valid, false);
  }
  assert.equal(planTags(links, ids, 'rename', '1', 'x,y').valid, false);
});

test('organizer distinguishes exact duplicate URLs from anchors and other pages', () => {
  const links = [link('a'), link('b'), link('c', '/#part'), link('d', '?q=1')];
  const matches = key => filterOrganizer(links, key, {}, new Set(), {}).map(item => item.id);
  assert.deepEqual(matches('exact'), ['a', 'b']);
  assert.deepEqual(matches('similar'), ['a', 'b', 'c']);
  assert.deepEqual(matches('domain'), ['a', 'b', 'c', 'd']);
  assert.deepEqual(getDuplicateLinkGroups(links), [links.slice(0, 2)]);
});

test('review respects the chosen primary and inherits hidden and pinned status', () => {
  const a = link('a', '', { categoryId: 'secret', pinned: true, note: 'A' });
  const b = link('b', '', { note: 'B' });
  const next = mergeDuplicateLinksByGroups([a, b], [[b, a]], hidden);
  assert.equal(next.mergedCount, 1);
  assert.equal(next.links[0].id, 'b');
  assert.equal(next.links[0].note, 'B');
  assert.equal(next.links[0].hidden, true);
  assert.equal(next.links[0].pinned, true);
  assert.equal(b.hidden, undefined);
});

test('moving from hidden category stays hidden and skips private data', () => {
  const links = [link('a', '', { categoryId: 'secret' }), link('b', '', { categoryId: '__private__' })];
  const plan = planMove(links, ids, 'public', hidden);
  assert.equal(plan.changed, 1);
  assert.equal(plan.protectedCount, 1);
  assert.equal(plan.next[0].hidden, true);
  assert.equal(plan.next[1], links[1]);
  assert.equal(planMove(links, ids, '__private__', hidden).next, links);
  assert.equal(planTags(links, ids, 'add', 'x').next[1], links[1]);
});

test('inactive filter requires known dates and health filters exclude ignored results', () => {
  const links = [link('a'), link('b'), link('c')];
  const health = { a: { state: 'dead' }, b: { state: 'timeout' }, c: { state: 'dead' } };
  const matches = key => filterOrganizer(links, key, health, new Set(['c']), { a: 1, b: 2 }, 90 * 86400000 + 1);
  assert.deepEqual(matches('inactive'), [links[0]]);
  assert.deepEqual(matches('dead'), [links[0]]);
  assert.deepEqual(matches('timeout'), [links[1]]);
});
