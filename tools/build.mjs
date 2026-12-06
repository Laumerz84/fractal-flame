// Builds the single-file toy: src/template.html + src/style.css + src/body.html + src/js/*.js -> index.html
// The js files are fragments of ONE closure, joined in file-name order; they are not standalone scripts.
//   node tools/build.mjs [--check]     (--check: fail if index.html is out of date)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rd = (p) => fs.readFileSync(path.join(root, p), 'utf8').replace(/\r\n/g, '\n');
const jsDir = path.join(root, 'src/js');
const js = fs.readdirSync(jsDir).filter((f) => f.endsWith('.js')).sort().map((f) => rd('src/js/' + f)).join('');
const out = rd('src/template.html')
  .replace('/*{{CSS}}*/\n', () => rd('src/style.css'))
  .replace('<!--{{BODY}}-->\n', () => rd('src/body.html'))
  .replace('/*{{JS}}*/\n', () => js);
const target = path.join(root, 'index.html');
if (process.argv.includes('--check')) {
  if (fs.readFileSync(target, 'utf8') !== out) { console.error('index.html is out of date: run node tools/build.mjs'); process.exit(1); }
  console.log('index.html is up to date');
} else {
  fs.writeFileSync(target, out);
  console.log('index.html written,', out.length, 'chars');
}
