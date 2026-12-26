import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

const html = readFileSync('dist/index.html', 'utf8');
const assets = [...new Set([...html.matchAll(/(?:src|href)="\/(assets\/[^"]+\.(?:js|css))"/g)].map(m => m[1]))];
const entry = assets.find(file => /^assets\/index-.*\.js$/.test(file));
if (!entry || !assets.some(file => file.endsWith('.css'))) throw Error('Missing entry script or stylesheet');
let total = 0;
for (const file of assets) {
  const size = gzipSync(readFileSync('dist/' + file)).length;
  console.log(file, size, 'bytes gzip');
  total += size;
  if (file === entry && size > 160000) throw Error('Entry script exceeds 160000 gzip bytes');
}
console.log('Initial assets:', total, 'bytes gzip');
if (total > 260000) throw Error('Initial assets exceed 260000 gzip bytes');
