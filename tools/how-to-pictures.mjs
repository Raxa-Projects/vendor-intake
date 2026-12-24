// Retakes the pictures in docs/how-to.md from the built app, with made-up data.
// Run: npm run build && npm run how-to-pictures
import { createRequire } from 'module';
import { readFileSync, mkdirSync } from 'fs';
import { createServer } from 'http';
import { fileURLToPath } from 'url';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const out = fileURLToPath(new URL('../docs/how-to/', import.meta.url));
mkdirSync(out, { recursive: true });
const html = readFileSync(new URL('../dist/vendor-intake.html', import.meta.url));
const samplePdf = Buffer.from('%PDF-1.4\n% made-up document for screenshots\n%%EOF\n');
let form = '';
const srv = createServer((q, r) => {
  r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  r.end(q.url.startsWith('/form') ? form : html);
});
await new Promise(r => srv.listen(0, '127.0.0.1', r));
const U = `http://127.0.0.1:${srv.address().port}/`;
const b = await chromium.launch().catch(() => chromium.launch({ executablePath: '/opt/pw-browsers/chromium' }));
const V = { viewport: { width: 1000, height: 640 }, deviceScaleFactor: 2, acceptDownloads: true, timezoneId: 'America/Los_Angeles' };
const shot = (p, n, o = {}) => p.screenshot({ path: `${out}${n}.jpg`, type: 'jpeg', quality: 80, ...o });
// Draws an orange ring around the thing to click, only for the picture.
const ring = async (p, sel, n, o) => {
  const e = p.locator(sel).first();
  await p.evaluate(() => document.activeElement && document.activeElement.blur());   // no focus box, so there is only one ring
  await e.evaluate(x => { x.style.outline = '4px solid #d9480f'; x.style.outlineOffset = '4px'; });
  await shot(p, n, o);
  await e.evaluate(x => { x.style.outline = ''; x.style.outlineOffset = ''; });
};
// Scrolls so the thing to click sits near the bottom of the picture.
const atBottom = (p, sel) => p.locator(sel).evaluate(e => { e.scrollIntoView({ block: 'end' }); scrollBy(0, 40); });
const top = p => p.evaluate(() => scrollTo(0, 0));
async function company(p) {
  await p.fill('#company', 'Sample Facilities Co');
  await p.fill('#state', 'CA');
  await p.fill('#me-name', 'Jane Doe');
  await p.fill('#me-title', 'Risk Manager');
  await p.fill('#contact-email', 'vendors@samplefacilities.example');
  await p.fill('#contact-phone', '(555) 010-0142');
}
try {
  const c = await b.newContext(V);
  c.setDefaultTimeout(8000);
  const p = await c.newPage();
  p.on('pageerror', e => { throw e; });
  // Stands in for the computer's own folder window, which a script can't click. Records stay in memory.
  await p.addInitScript(() => {
    window.showDirectoryPicker = async () => {
      const m = window.VIMemFolder.create('Vendor Records');
      m.requestPermission = async () => 'granted';
      return m;
    };
  });
  await p.goto(U);
  await ring(p, '#pick', '1-pick-folder');
  await p.click('#pick');
  await p.locator('#company').waitFor();
  await company(p);
  await atBottom(p, '#create');
  await ring(p, '#create', '2-company');
  await p.click('#create');
  await p.locator('#accept').waitFor();
  for (const t of [1, 2, 3]) {
    await p.click(`[data-group=service-provider-tier-${t}]`);
    if (t === 2) { await atBottom(p, '#accept'); await ring(p, '#accept', '3-requirements'); }
    await p.click('#accept');
    await p.locator(`[data-group=service-provider-tier-${t}] .chip`, { hasText: 'Accepted' }).waitFor();
  }
  console.log('requirements done');
  await p.click('nav button[data-view=agreements]');
  await p.fill('#ag-name', 'Site safety rules');
  await p.fill('#ag-text', 'SAMPLE. Check in at the front office.');
  await p.click('#ag-save');
  await p.locator('.banner.ok').waitFor();
  await p.click('nav button[data-view=invite]');
  await p.selectOption('#inv-group', 'service-provider-tier-2');
  await p.fill('#inv-name', 'Sample Cleaning Co');
  await p.fill('#inv-email', 'office@samplecleaning.example');
  await p.click('#create-form');
  const pass = (await p.textContent('#passphrase')).trim();
  await top(p);
  await ring(p, '#download-form', '4-invite');
  let [d] = await Promise.all([p.waitForEvent('download'), p.click('#download-form')]);
  form = readFileSync(await d.path());
  console.log('invite done');

  const f = await c.newPage();
  const pdf = name => ({ name, mimeType: 'application/pdf', buffer: samplePdf });
  await f.goto(U + 'form');
  await f.click('#next');
  await f.fill('#legalName', 'Sample Cleaning Co LLC');
  await f.selectOption('#entityType', 'llc');
  await f.fill('#physicalAddress', '100 Sample Way, Anytown, CA 90000');
  await f.check('#remitSame');
  await top(f);
  await shot(f, '5-vendor-form');
  await f.click('#next');
  await f.fill('#c-primary-name', 'Sam Example');
  await f.fill('#c-primary-phone', '(555) 010-0110');
  await f.fill('#c-primary-email', 'sam@samplecleaning.example');
  for (const r of ['ar', 'safety', 'emergency', 'banking']) await f.selectOption(`#c-${r}-who`, 'same:primary');
  await f.click('#next');
  await f.fill('#nameOnReturn', 'Sample Cleaning Co LLC');
  await f.selectOption('#classification', 'llc');
  await f.fill('#tin', '12-3456789');
  await f.setInputFiles('#w9-file', pdf('sample w9.pdf'));
  await f.locator('#w9-file-status', { hasText: 'Attached' }).waitFor();
  await f.click('#next');
  await f.click('#method-check');
  await f.click('#next');
  await f.setInputFiles('#coi-file', pdf('sample coi.pdf'));
  await f.locator('#coi-file-status', { hasText: 'Attached' }).waitFor();
  await f.click('#next');
  await f.check('#ag-site-safety-rules');
  await f.click('#next');
  await f.fill('#sign-name', 'Sam Example');
  await f.fill('#sign-title', 'Owner');
  await f.check('#consent');
  await f.check('#intent');
  await f.click('#next');
  await f.locator('#step-title', { hasText: 'final copy' }).waitFor();
  await f.click('#next');
  await f.fill('#passphrase', pass);
  [d] = await Promise.all([f.waitForEvent('download'), f.click('#build')]);
  const sub = { name: d.suggestedFilename(), mimeType: 'application/octet-stream', buffer: readFileSync(await d.path()) };

  await p.bringToFront();
  await p.click('nav button[data-view=import]');
  await p.setInputFiles('#imp-file', sub);
  await p.locator('.banner.info').first().waitFor();
  await p.fill('#imp-pass', pass);
  await p.click('#unlock');
  await p.locator('.banner.ok', { hasText: 'match' }).waitFor();
  await top(p);
  await ring(p, '#unlock', '6-import');
  await p.click('#save-import');
  await p.click('#start-review');
  await p.locator('.banner.ok', { hasText: 'Review started' }).waitFor();
  await p.click('#coi-open');
  console.log('import done');
  await p.fill('#coi-insured', 'Sample Cleaning Co LLC');
  for (const e of await p.$$('#coi-card select[id^=coi-applies-]')) await e.selectOption('no');
  const nextYear = new Date(Date.now() + 365 * 86400000).toISOString().slice(0, 10);   // always in the future
  for (const [sel, v] of [['coi-carrier-', 'Sample Mutual'], ['coi-exp-', nextYear]])
    for (const e of await p.$$(`#coi-card [id^=${sel}]`)) if (await e.isVisible()) await e.fill(v);
  for (const [sel, v] of [['coi-rating-', 'A'], ['coi-size-', 'VIII']])
    for (const e of await p.$$(`#coi-card [id^=${sel}]`)) if (await e.isVisible()) await e.selectOption(v);
  const ids = await p.$$eval('#coi-card input[id^=coi-lim-]', a => a.filter(e => e.offsetParent).map(e => e.id));
  for (const i of ids) await p.fill('#' + i, i.includes('aggregate') ? '2M' : '1M');
  for (const i of await p.$$eval('#coi-card select[id^=coi-cond-]', a => a.map(e => e.id))) await p.selectOption('#' + i, 'yes');
  for (const i of await p.$$eval('#coi-card input[id^=coi-cond-]', a => a.map(e => e.id))) await p.fill('#' + i, '30');
  await atBottom(p, '#coi-save');
  await ring(p, '#coi-save', '7-coi-check');
  await p.click('#coi-save');
  await p.locator('.banner', { hasText: 'COI check saved' }).waitFor(); await p.waitForTimeout(400);
  await p.click('#go-decision');
  await p.check('#dec-approve');
  for (const x of await p.$$('#dec-checks input[type=checkbox]')) await x.check();
  await p.locator('#save-decision').scrollIntoViewIfNeeded();
  await ring(p, '#save-decision', '8-decision');
  await p.click('#save-decision');
  await p.locator('.chip', { hasText: 'Approved' }).first().waitFor(); await p.waitForTimeout(400);
  await p.click('text=Back to vendors');
  await p.click('[data-tab="4 Complete"]');
  await p.locator('[data-vendor=V-0001]').waitFor();
  await top(p);
  await ring(p, '[data-tab="4 Complete"]', '9-complete');
  console.log('9 pictures saved in docs/how-to');
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
} finally {
  await b.close();
  srv.close();
}
