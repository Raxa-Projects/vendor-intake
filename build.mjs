// Builds the single-file apps. No runtime dependencies.
//   dist/vendor-intake.html        reviewer app (the company opens this)
//   dist/vendor-form-sample.html   a vendor form with made-up settings, for trying the vendor side
// The reviewer app carries the vendor form template inside it and fills it in at Invite.
// Run: node build.mjs
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, 'src');
/* Line endings are made the same on the way in. The built files are committed and CI fails when they
   differ from a fresh build, so the output must not depend on how git checked the sources out. */
const read = (p) => readFileSync(join(src, p), 'utf8').replace(/\r\n/g, '\n');
const pkg = JSON.parse(readFileSync(join(here, 'package.json'), 'utf8'));
const jsonForScript = (value) => JSON.stringify(value).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');

function inline(html, extra) {
  html = html.replace(/\/\*@inline ([^*]+)\*\//g, (_, p) => {
    const text = read(p.trim());
    if (/<\/script[\s>\/]/i.test(text) || /<\/style[\s>\/]/i.test(text)) throw new Error(`${p} contains a closing script or style tag`);
    return text;
  });
  html = html.replace(/\/\*@inline-json ([^*]+)\*\//g, (_, p) => jsonForScript(JSON.parse(read(p.trim()))));
  for (const [marker, value] of Object.entries(extra || {})) {
    if (!html.includes(marker)) throw new Error('Missing marker ' + marker);
    html = html.replace(marker, () => value);
  }
  if (/@inline/.test(html)) throw new Error('Unresolved @inline marker');
  return html.replace('</title>', `</title>\n<meta name="generator" content="Vendor Intake ${pkg.version}">`);
}

/* Vendor form template. The reviewer app swaps the config marker for each vendor. */
const CONFIG_MARKER = '{"vi":"CONFIG"}';
const formTemplate = inline(read('form/index.html'));
if (formTemplate.split(CONFIG_MARKER).length !== 2) throw new Error('Form template must hold the config marker exactly once');

const app = inline(read('index.html'), { '/*@form-template*/': jsonForScript({ marker: CONFIG_MARKER, html: formTemplate }) });

/* Sample vendor form with made-up settings. */
const sampleConfig = JSON.parse(readFileSync(join(here, 'samples', 'vendor-form-config.sample.json'), 'utf8'));
const sampleForm = formTemplate.replace(CONFIG_MARKER, () => jsonForScript(sampleConfig));

mkdirSync(join(here, 'dist'), { recursive: true });
writeFileSync(join(here, 'dist', 'vendor-intake.html'), app);
writeFileSync(join(here, 'dist', 'vendor-form-sample.html'), sampleForm);
console.log(`dist/vendor-intake.html       ${(app.length / 1024).toFixed(1)} KB`);
console.log(`dist/vendor-form-sample.html  ${(sampleForm.length / 1024).toFixed(1)} KB`);
