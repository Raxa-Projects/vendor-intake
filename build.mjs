// Builds dist/vendor-intake.html: one file, no runtime dependencies.
// Run: node build.mjs
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, 'src');
const read = (p) => readFileSync(join(src, p), 'utf8');

let html = read('index.html');
html = html.replace(/\/\*@inline ([^*]+)\*\//g, (_, p) => {
  const text = read(p.trim());
  if (/<\/script/i.test(text) || /<\/style/i.test(text)) throw new Error(`${p} contains a closing script or style tag`);
  return text;
});
html = html.replace(/\/\*@inline-json ([^*]+)\*\//g, (_, p) => {
  const json = JSON.stringify(JSON.parse(read(p.trim())));
  return json.replace(/</g, '\\u003c');
});
if (/@inline/.test(html)) throw new Error('Unresolved @inline marker');

const pkg = JSON.parse(readFileSync(join(here, 'package.json'), 'utf8'));
html = html.replace('<title>Vendor Intake</title>', `<title>Vendor Intake</title>\n<meta name="generator" content="Vendor Intake ${pkg.version}">`);

mkdirSync(join(here, 'dist'), { recursive: true });
writeFileSync(join(here, 'dist', 'vendor-intake.html'), html);
console.log(`dist/vendor-intake.html  ${(html.length / 1024).toFixed(1)} KB`);
