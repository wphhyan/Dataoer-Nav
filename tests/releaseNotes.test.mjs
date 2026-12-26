import test from 'node:test';
import assert from 'node:assert/strict';
import { releaseNotes } from '../scripts/release-notes.mjs';
import { readFileSync } from 'node:fs';

test('release notes exclude unreleased changes and adjacent versions', () => {
  const log = readFileSync(new URL('../CHANGELOG.md', import.meta.url), 'utf8');
  const one = releaseNotes(log, 'v0.10.1');
  const two = releaseNotes(log, 'v0.10.2');
  assert.match(one, /回收站/);
  assert.doesNotMatch(one, /AI 密钥/);
  assert.match(two, /AI 密钥/);
  assert.match(two, /同步冲突/);
  assert.doesNotMatch(two, /回收站|预览书签/);
});

test('release extraction rejects missing, duplicate, empty and invalid versions', () => {
  const section = '## [v1.0.0] - 2026-12-26\r\n### Notes\r\n- Example\r\n';
  assert.equal(releaseNotes(section, 'v1.0.0'), '### Notes\n- Example');
  for (const log of ['', section.repeat(2), '## [v1.0.0]\n\n']) {
    assert.throws(() => releaseNotes(log, 'v1.0.0'));
  }
  assert.throws(() => releaseNotes(section, 'v1.0.0-rc'));
});
