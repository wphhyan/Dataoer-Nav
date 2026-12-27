import { performance } from 'node:perf_hooks';
import assert from 'node:assert/strict';
import { loadTsModule } from '../tests/_helpers/loadTs.mjs';

const { searchLinks } = await loadTsModule('src/utils/search.ts');
const { getDuplicateLinkGroups } = await loadTsModule('src/utils/linkMerge.ts');
const { countChanges } = await loadTsModule('src/utils/countChanges.ts');
const { parseBackup } = await loadTsModule('src/utils/parseBackup.ts');

function median(fn, expected) {
  assert.equal(fn(), expected);
  const times = Array.from({length: 7}, () => {
    const start = performance.now();
    const count = fn();
    const elapsed = performance.now() - start;
    assert.equal(count, expected);
    return elapsed;
  });
  return times.sort((a,b) => a-b)[3].toFixed(2);
}

console.log('Bookmarks | search | duplicates | single edit diff | JSON parse (median ms)');
for (const n of [1000, 5000, 10000, 50000]) {
  const links = Array.from({length:n}, (_,i) => ({
    id: String(i), title: 'Bookmark ' + i, url: 'https://example.org/' + (i % (n - 10)),
    categoryId: 'dev', description: 'Documentation', tags: [i % 10 ? 'general' : 'special'], createdAt: i
  }));
  const edited = links.slice();
  edited[0] = {...links[0], title: 'Edited'};
  const json = JSON.stringify({links,categories:[{id:'dev', name:'Dev'}]});
  console.log([n,
    median(() => searchLinks(links, 'special', {pinyin:false}).length, n/10),
    median(() => getDuplicateLinkGroups(links).length, 10),
    median(() => countChanges(links, edited).edited, 1),
    median(() => parseBackup(json).links.length, n)
  ].join(' | '));
}
