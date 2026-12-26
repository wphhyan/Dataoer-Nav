import test from 'node:test';
import assert from 'node:assert/strict';
import { loadTsModule } from './_helpers/loadTs.mjs';

const { countChanges } = await loadTsModule('src/utils/countChanges.ts');
const { parseBackup } = await loadTsModule('src/utils/parseBackup.ts');
const item = (id, categoryId = 'dev') => ({id, categoryId, title:id, url:'https://example.org/'+id});

test('change summary preserves add/edit/delete semantics and ignores private data', () => {
  const links = [item('a'), item('b'), item('c'), item('private','__private__')];
  const next = [item('c'), {...item('b'), tags:['new']}, item('d')];
  assert.deepEqual(countChanges(links,next), {added:1,removed:1,edited:1});
  assert.deepEqual(countChanges(links,links), {added:0,removed:0,edited:0});
  assert.deepEqual(countChanges(links,[...links].reverse()), {added:0,removed:0,edited:0});
});
test('backup validator rejects malformed structures and duplicate categories', () => {
  const cat = {id:'dev',name:'Dev'};
  for (const input of ['{','{}','null',JSON.stringify({links:[],categories:[cat,cat]})]) {
    assert.throws(() => parseBackup(input));
  }
});
test('backup parser keeps valid routes and drops dangerous URLs before preview', () => {
  const link = {...item('a'), routes:[{name:'LAN',url:'http://nas.lan'},{name:'bad',url:'javascript:alert(1)'}]};
  const parsed = parseBackup(JSON.stringify({categories:[{id:'dev',name:'Dev'}],
    links:[link,{...item('b'),url:'data:text/plain,abc'}]}));
  assert.equal(parsed.links.length,1);
  assert.deepEqual(parsed.links[0].routes.map(route => route.name),['LAN']);
});
