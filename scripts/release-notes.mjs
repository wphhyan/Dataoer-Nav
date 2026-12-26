import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export function releaseNotes(markdown, tag) {
  if (!/^v\d+\.\d+\.\d+$/.test(tag)) throw new Error('Expected a stable vX.Y.Z tag');
  const sections = markdown.replace(/\r\n/g, '\n').split(/^## +/m);
  const matches = sections.filter(section => section.split('\n')[0].split(']')[0] === '[' + tag);
  if (matches.length !== 1) throw new Error('Expected exactly one CHANGELOG section for ' + tag);
  const body = matches[0].split('\n').slice(1).join('\n').trim();
  if (!body) throw new Error('Empty release notes for ' + tag);
  return body;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const tag = process.argv[2] || 'v' + JSON.parse(readFileSync('package.json', 'utf8')).version;
  console.log(releaseNotes(readFileSync('CHANGELOG.md', 'utf8'), tag));
}
