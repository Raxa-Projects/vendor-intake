// Browser test of the built file in demo mode (no folder picker).
// Run: node build.mjs && node tests/e2e.mjs               the app served from 127.0.0.1, demo records in browser private storage
//      node build.mjs && node tests/e2e.mjs --from-disk   the app opened from the file on disk, the way the README tells people to.
//                                                         The browser gives such a page no private storage, so the demo runs in memory.
import { createServer } from 'node:http';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const unknown = process.argv.slice(2).filter(a => a !== '--from-disk');
if (unknown.length) { console.error('Unknown argument: ' + unknown.join(' ') + '. Run with no argument, or with --from-disk.'); process.exit(2); }

const html = readFileSync(new URL('../dist/vendor-intake.html', import.meta.url));
let formHtml = '';   // the vendor form the reviewer app made, served at /form.html
const otherForms = new Map();   // other vendor forms made during the run, by the path each is served at
const server = createServer((req, res) => {
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  res.end(otherForms.get(req.url.split('?')[0]) || (req.url.startsWith('/form.html') ? formHtml : html));
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}/`;
const FROM_DISK = process.argv.includes('--from-disk');
const diskUrl = new URL('../dist/vendor-intake.html', import.meta.url).href;
const appUrl = FROM_DISK ? diskUrl : url;   // where the reviewer app is opened from; the vendor form is always served

const launch = async (o = {}) => { try { return await chromium.launch(o); } catch { return chromium.launch({ ...o, executablePath: '/opt/pw-browsers/chromium' }); } };
const browser = await launch();
/* Lets a check look inside the demo's records wherever they are kept: private storage, or the in-memory folder. */
const LOOK_IN = () => {
  let real;
  Object.defineProperty(window, 'VIMemFolder', { configurable: true, get() { return real; }, set(v) { real = { create: n => (window.__mem = v.create(n)) }; } });
  window.__demoRoot = async () => window.__mem || (await navigator.storage.getDirectory()).getDirectoryHandle('Vendor Records (demo)');
};
{ const newContext = browser.newContext.bind(browser);
  browser.newContext = async (o) => { const c = await newContext(o); await c.addInitScript(LOOK_IN); return c; };
  browser.newPage = async (o) => (await browser.newContext(o)).newPage(); }
const expected = (u) => u.startsWith(url) || u.startsWith('blob:') || (FROM_DISK && u.startsWith('file:'));

const errors = [];
let passed = 0;
// Every page records any text node that is only a code word like "null" (replaceChildren and append
// turn a null argument into the text "null"). Checked after every step.
const STRAY = () => {
  window.__stray = [];
  const bad = /^(?:null|undefined|NaN)+$/;
  const scan = n => { if (n.nodeType === 3 && bad.test(n.nodeValue.trim())) { window.__stray.push(n.nodeValue.trim()); console.error('stray text on page: ' + n.nodeValue.trim()); }
    else if (n.nodeType === 1) for (const c of n.childNodes) scan(c); };
  new MutationObserver(ms => ms.forEach(m => m.addedNodes.forEach(scan)))
    .observe(document, { childList: true, subtree: true });
};
async function noStrayText(name) {
  for (const p of browser.contexts().flatMap(c => c.pages())) {
    if (p.isClosed()) continue;
    const hits = await p.evaluate(() => window.__stray || []).catch(() => []);
    assert.deepEqual(hits, [], `${name}: page showed stray text ${JSON.stringify(hits)}`);
  }
}
async function step(name, fn) { await fn(); await noStrayText(name); passed++; console.log('ok  ' + name); }
async function downloaded(page, click) {
  const [dl] = await Promise.all([page.waitForEvent('download'), click()]);
  return { name: dl.suggestedFilename(), bytes: readFileSync(await dl.path()) };
}
let lastPage = null;
function watch(page, label) {
  lastPage = page;
  page.on('pageerror', e => errors.push(label + ': ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(label + ': ' + m.text()); });
  page.on('request', r => { if (!expected(r.url())) errors.push(label + ': unexpected network request: ' + r.url()); });
}
const fakePdf = Buffer.from('%PDF-1.4\n% made-up W-9 for tests\n%%EOF\n');

/* One style value of a control at rest, with the mouse on it, and with the mouse held down on it. */
async function restHoverPressed(page, selector, prop = 'backgroundColor') {
  const read = () => page.locator(selector).first().evaluate((el, p) => getComputedStyle(el)[p], prop);
  const settle = () => page.waitForTimeout(260);   // a little longer than the longest colour fade
  await page.mouse.move(1, 1); await settle();
  const rest = await read();
  await page.locator(selector).first().hover(); await settle();
  const hover = await read();
  await page.mouse.down(); await settle();
  const pressed = await read();
  await page.mouse.move(1, 1); await page.mouse.up(); await settle();   // let go away from the control, so nothing is clicked
  return { rest, hover, pressed };
}
const allDiffer = s => s.rest !== s.hover && s.hover !== s.pressed && s.rest !== s.pressed;

/* ---------- helpers for the steps that need a records folder of their own ---------- */
/* A reviewer in a fresh demo records folder, set up and standing on Insurance requirements. */
async function freshReviewer(label) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, acceptDownloads: true });
  const p = await ctx.newPage(); watch(p, label);
  await p.addInitScript(STRAY);
  await p.goto(appUrl + '?demo');
  await p.fill('#company', 'Sample Facilities Co');
  await p.fill('#me-name', 'John Doe');
  await p.fill('#me-title', 'Risk Manager');
  await p.click('#create');
  await p.getByRole('heading', { name: 'Insurance requirements' }).waitFor();
  return { ctx, p };
}
async function markNotRequired(p, tier, version) {
  await p.click(`[data-group=service-provider-tier-${tier}]`);
  await p.fill('#dec-reason', 'These vendors only work remotely.');
  await p.click('#not-required');
  await p.locator('.banner.ok', { hasText: `Saved as version ${version}.` }).waitFor();
}
async function saveContact(p) {
  await p.click('nav button[data-view=settings]');
  await p.fill('#s-contact-email', 'ap@samplefacilities.example');
  await p.fill('#s-contact-phone', '(555) 010-0142');
  await p.click('#save-settings');
  await p.locator('.banner.ok', { hasText: 'Settings saved' }).waitFor();
}
/* Invites one vendor, under the given tier when one is named. Returns what Invite offered, the note under that list,
   what the hand-over screen says the form asks for, the passphrase and the form. */
async function invite(p, name, groupId, twoPresses) {
  await p.click('nav button[data-view=invite]');
  await p.locator('#inv-group').waitFor();
  const offered = await p.locator('#inv-group option').allTextContents();
  if (groupId) await p.selectOption('#inv-group', groupId);
  const note = (await p.textContent('#inv-asks', { timeout: 5000 })).trim();
  await p.fill('#inv-name', name);
  let drawn = null;
  if (twoPresses) {
    /* Two presses before the first has finished. Each form made draws one passphrase, so count those. */
    await p.evaluate(() => {
      const draw = window.VISeal.newPassphrase;
      window.__drawn = 0;
      window.VISeal.newPassphrase = () => { window.__drawn++; return draw(); };
      const b = document.querySelector('#create-form'); b.click(); b.click();
    });
    await p.locator('#passphrase').waitFor();
    await p.waitForTimeout(300);   // room for a second, unwanted form to finish, so the count is final
    drawn = await p.evaluate(() => { const n = window.__drawn; delete window.__drawn; return n; });
  } else await p.click('#create-form');
  const pass = (await p.textContent('#passphrase')).trim();
  const asks = (await p.textContent('#form-asks', { timeout: 5000 })).trim();
  const form = (await downloaded(p, () => p.click('#download-form'))).bytes.toString('utf8');
  return { offered, note, pass, asks, form, drawn };
}
/* A vendor fills in a form that asks for no insurance, on a phone, and downloads the locked file. */
async function fillBareForm(path, pass, vendor) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, acceptDownloads: true });
  const f = await ctx.newPage(); watch(f, vendor + ', vendor form');
  await f.addInitScript(STRAY);
  await f.goto(url + path);
  await f.locator('h1', { hasText: 'Welcome, ' + vendor }).waitFor();
  await f.click('#next');
  await f.fill('#legalName', vendor + ' LLC');
  await f.selectOption('#entityType', 'llc');
  await f.fill('#physicalAddress', '100 Sample Way, Anytown, CA 90000');
  await f.check('#remitSame');
  await f.click('#next');
  await f.fill('#c-primary-name', 'Sam Example');
  await f.fill('#c-primary-phone', '(555) 010-0110');
  await f.fill('#c-primary-email', 'sam@samplevendor.example');
  for (const r of ['ar', 'safety', 'emergency', 'banking']) await f.selectOption(`#c-${r}-who`, 'same:primary');
  await f.click('#next');
  await f.fill('#nameOnReturn', vendor + ' LLC');
  await f.selectOption('#classification', 'llc');
  await f.fill('#tin', '12-3456789');
  await f.setInputFiles('#w9-file', { name: 'w9 signed.pdf', mimeType: 'application/pdf', buffer: fakePdf });
  await f.locator('#w9-file-status', { hasText: 'Attached' }).waitFor();
  await f.click('#next');
  await f.click('#method-check');
  await f.click('#next');
  /* Payment goes straight to Agreements: there is no Insurance step to fill in. */
  await f.locator('.lbl', { hasText: 'Step 6 of 9: Agreements' }).waitFor();
  await f.click('#next');
  await f.locator('h1', { hasText: 'Review and sign' }).waitFor({ timeout: 10000 });
  assert.deepEqual(await f.locator('.card dl.sum dt').allTextContents(), ['Business', 'Business type', 'Main contact', 'Tax ID', 'Payment', 'Attachments', 'Agreements'],
    'the summary lists what the form asked for, with no Insurance row');
  await f.fill('#sign-title', 'Owner');
  await f.check('#consent');
  await f.check('#intent');
  await f.click('#next');
  await f.locator('#step-title', { hasText: 'Check your final copy' }).waitFor();
  assert.equal(await f.locator('[data-part=insurance]').count(), 0, 'the final copy has no Insurance part');
  await f.click('#next');
  await f.fill('#passphrase', pass);
  const sub = await downloaded(f, () => f.click('#build'));
  assert.equal(sub.bytes.subarray(0, 7).toString(), 'VISUB1\n');
  await ctx.close();
  return sub;
}
/* Unlocks a vendor's file on Import and stops on the preview, before it is saved. */
async function unlockImport(p, sub) {
  lastPage = p;   // the vendor form's page is closed; a failure from here on should print the reviewer's page
  await p.click('nav button[data-view=import]');
  await p.setInputFiles('#imp-file', { name: sub.name, mimeType: 'application/octet-stream', buffer: sub.bytes });
  await p.locator('.banner.info', { hasText: 'Passphrase filled in' }).waitFor();
  await p.click('#unlock');
  await p.locator('.banner.ok', { hasText: 'file check codes match' }).waitFor();
  await p.locator('#own-checks li[data-check=form]', { hasText: 'This is the form you sent, unchanged.' }).waitFor();
}

try {
  const page = await browser.newPage();
  await page.addInitScript(STRAY);
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('request', r => { if (!expected(r.url())) errors.push('Unexpected network request: ' + r.url()); });

  await step('start screen offers folder and demo', async () => {
    await page.goto(appUrl);
    await page.getByRole('button', { name: 'Try the demo' }).waitFor();
    assert.equal(await page.isVisible('#nav'), false, 'no menu until a records folder is open: its screens need one');
    await page.locator('#demo-note', { hasText: FROM_DISK ? 'in this tab only' : 'in this browser only' }).waitFor();
    assert.equal(await page.textContent('#disclaimer'), 'Vendor Intake walks you through a typical vendor review. Set it up to fit your business. Every business has its own risk appetite, so the final call is always yours.');
    assert.equal(await page.locator('#app').evaluate(el => [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim() === 'null')), false);
  });

  await step('first-time setup validates and creates the records folder', async () => {
    await page.getByRole('button', { name: 'Try the demo' }).click();
    await page.getByRole('button', { name: 'Create records folder' }).click();
    await page.locator('.banner.bad').filter({ hasText: 'Enter the company name' }).waitFor();
    assert.equal(await page.isVisible('#nav'), false, 'no menu on the set-up screen either');
    await page.fill('#company', 'Sample Facilities Co');
    await page.fill('#state', 'ca');
    await page.fill('#me-name', 'John Doe');
    await page.fill('#me-title', 'Risk Manager');
    assert.equal(await page.isChecked('#fmcsa'), false, 'FMCSA lookups off by default');
    assert.equal(await page.isChecked('#track-all'), false, 'Track all policies off by default');
    await page.getByRole('button', { name: 'Create records folder' }).click();
    await page.getByRole('heading', { name: 'Insurance requirements' }).waitFor();
    const tree = await page.evaluate(async () => {
      const root = await window.__demoRoot();
      const names = []; for await (const [n] of root.entries()) names.push(n);
      const s = JSON.parse(await (await (await root.getFileHandle('settings.json')).getFile()).text());
      return { names: names.sort(), state: s.company.state };
    });
    for (const n of ['1 New', '2 In Progress', '3 Failed', '4 Complete', '_locks', 'agreements', 'invites', 'rules', 'settings.json'])
      assert.ok(tree.names.includes(n), n);
    assert.equal(tree.state, 'CA');
  });

  await step('requirements show the notice, samples, sources and scores', async () => {
    await page.getByText('They are not insurance or legal advice').waitFor();
    assert.equal(await page.locator('#app').evaluate(el => el.innerText.trim().startsWith('null')), false, 'no stray null text');
    assert.equal(await page.inputValue('#t-cgl-each-occurrence'), '$1M');
    assert.equal(await page.locator('#editor a[href^=http]').count(), 0, 'source links live in Help, not in the table');
    await page.click('[data-group=broker-forwarder]');
    await page.locator('#editor tr[data-line=professional] .chip', { hasText: 'RaxaRisk opinion' }).waitFor();
    /* An unsaved edit is not dropped without asking. */
    const target = await page.inputValue('#t-professional-each-claim');
    await page.fill('#t-professional-each-claim', '3M');
    await page.locator('#t-professional-each-claim').blur();
    let asked = '';
    page.once('dialog', d => { asked = d.message(); return d.dismiss(); });
    await page.click('#see-sources');
    assert.match(asked, /unsaved changes/);
    assert.equal(await page.inputValue('#t-professional-each-claim'), '$3M', 'the edit is still there');
    page.once('dialog', d => d.accept());
    await page.click('#see-sources');
    await page.locator('#no-endorsement', { hasText: "don't endorse or sponsor Vendor Intake" }).waitFor();
    assert.equal(await page.locator('#sources-table tbody tr').count(), 12);
    await page.locator('#sources-table a[href^="https://inlocc.iu.edu"]').waitFor();
    await page.fill('#help-search', 'sources');
    await page.getByRole('heading', { name: 'Sources', exact: true }).waitFor();
    assert.equal(await page.locator('#sources-table tbody tr').count(), 12, 'searching for the page by name keeps its rows');
    await page.fill('#help-search', 'indiana');
    assert.equal(await page.locator('#sources-table tbody tr').count(), 1);
    await page.fill('#help-search', '');
    /* Each source says which vendor type and tier it backs. DGS backs carrier limits but only a condition for Tier 1. */
    const dgs = page.locator('#sources-table tbody tr', { has: page.getByRole('rowheader', { name: 'DGS', exact: true }) });
    assert.match(await dgs.locator('div', { hasText: 'Motor carrier: ' }).innerText(), /Auto liability/);
    assert.doesNotMatch(await dgs.locator('div', { hasText: 'Tier 1' }).innerText(), /Auto liability/);
    await page.click('nav button[data-view=requirements]');
    await page.click('[data-group=broker-forwarder]');
    assert.equal(await page.inputValue('#t-professional-each-claim'), target, 'the edit was not saved');
    await page.click('#see-sources');
    await page.getByRole('button', { name: 'Getting started', exact: true }).click();
    await page.click('nav button[data-view=requirements]');
    await page.click('[data-group=service-provider-tier-1]');
    await page.locator('#editor .score', { hasText: '7/10 Good' }).first().waitFor();
  });

  await step('home shows invites locked until requirements are decided', async () => {
    await page.click('nav button[data-view=home]');
    await page.locator('[data-gate=service-provider] .banner.warn', { hasText: 'Invites locked' }).waitFor();
    await page.locator('[data-gate=service-provider] button').click();
  });

  await step('accept Tier 1 samples as is saves version 1', async () => {
    await page.click('[data-group=service-provider-tier-1]');
    assert.equal(await page.textContent('#accept'), 'Accept samples as is');
    await page.click('#accept');
    await page.locator('.banner.ok', { hasText: 'Saved as version 1' }).waitFor();
    await page.locator('[data-group=service-provider-tier-1] .chip', { hasText: 'Accepted' }).waitFor();
  });

  await step('minimum above target blocks saving', async () => {
    await page.click('[data-group=service-provider-tier-2]');
    await page.fill('#m-cgl-each-occurrence', '3M'); await page.press('#m-cgl-each-occurrence', 'Tab');
    await page.locator('#problems', { hasText: 'minimum accepted is higher than the target' }).waitFor();
    assert.equal(await page.isDisabled('#accept'), true);
  });

  await step("edit Tier 2: umbrella ask, $5M target and $1M minimum, saves as Edited", async () => {
    await page.fill('#m-cgl-each-occurrence', '1M'); await page.press('#m-cgl-each-occurrence', 'Tab');
    await page.selectOption('#req-umbrella', 'always');
    await page.fill('#t-umbrella-each-occurrence', '5M'); await page.press('#t-umbrella-each-occurrence', 'Tab');
    assert.equal(await page.inputValue('#m-umbrella-each-occurrence'), '$5M', 'minimum follows target by default');
    await page.fill('#m-umbrella-each-occurrence', '1m'); await page.press('#m-umbrella-each-occurrence', 'Tab');
    assert.equal(await page.textContent('#accept'), 'Save edits');
    await page.click('#accept');
    await page.locator('.banner.ok', { hasText: 'Saved as version 2' }).waitFor();
    await page.locator('[data-group=service-provider-tier-2] .chip', { hasText: 'Edited' }).waitFor();
    const umb = await page.evaluate(async () => {
      const d = await (await (await window.__demoRoot())
        .getDirectoryHandle('rules')).getDirectoryHandle('insurance-requirements');
      const v = JSON.parse(await (await (await d.getFileHandle('v0002.json')).getFile()).text());
      const g = v.groups.find(x => x.id === 'service-provider-tier-2');
      return { lim: g.lines.find(l => l.id === 'umbrella').limits[0], who: g.decidedBy.name, prev: v.previousVersion };
    });
    assert.equal(umb.lim.target, 5000000); assert.equal(umb.lim.minimum, 1000000);
    assert.equal(umb.who, 'John Doe'); assert.equal(umb.prev, 1);
  });

  await step('not required needs a reason, then Tier 3 unlocks service provider invites', async () => {
    await page.click('[data-group=service-provider-tier-3]');
    await page.click('#not-required');
    await page.locator('.banner.bad', { hasText: 'Give a reason' }).waitFor();
    await page.fill('#dec-reason', 'We do not hire high-hazard contractors.');
    await page.click('#not-required');
    await page.locator('.banner.ok', { hasText: 'Invites unlocked for service providers' }).waitFor();
    await page.click('nav button[data-view=home]');
    await page.locator('[data-gate=service-provider] .banner.ok', { hasText: 'Invites unlocked' }).waitFor();
    await page.locator('[data-gate=motor-carrier] .banner.warn', { hasText: 'Invites locked' }).waitFor();
  });

  await step('carrier "company sets" lines must be filled or marked not required', async () => {
    await page.locator('[data-gate=motor-carrier] button').click();
    await page.locator('#problems', { hasText: 'Pollution liability' }).waitFor();
    assert.equal(await page.isDisabled('#accept'), true);
    await page.selectOption('#req-pollution', 'not-required');
    assert.equal(await page.isDisabled('#accept'), false);
  });

  await step(FROM_DISK ? 'decisions are kept while the tab stays open' : 'reload reopens the same records and keeps decisions', async () => {
    /* The in-memory demo does not survive a reload, and says so; the last steps check that. */
    page.once('dialog', d => d.accept());   // an edit to the requirements is still open: leave it
    if (FROM_DISK) await page.click('nav button[data-view=home]'); else await page.goto(url + '?demo');
    await page.locator('h1', { hasText: 'Sample Facilities Co' }).waitFor();
    await page.locator('[data-gate=service-provider] .banner.ok').waitFor();
  });

  await step('settings save to settings.json', async () => {
    await page.click('nav button[data-view=settings]');
    await page.click('#s-add-approver');
    await page.click('#s-add-approver');
    await page.locator('#s-approvers .ap-row').nth(1).locator('.ap-num', { hasText: 'Final say' }).waitFor();
    await page.locator('#s-approvers .ap-title').nth(0).fill('Regional Manager');
    await page.click('#save-settings');
    await page.locator('.banner.ok', { hasText: 'Settings saved' }).waitFor();
    assert.equal(await page.locator('#s-approvers .ap-row').count(), 1, 'an empty row is dropped');
    await page.locator('#s-approvers .ap-num', { hasText: '1. Final say' }).waitFor();
    await page.locator('#s-approvers button', { hasText: 'Remove' }).click();
    await page.click('#save-settings');
    await page.locator('.banner.ok', { hasText: 'Settings saved' }).waitFor();
    assert.equal(await page.locator('#s-approvers .ap-row').count(), 0);
  });

  await step(FROM_DISK ? 'leaving would wipe the in-memory demo, so the page asks first' : 'leaving a demo the browser keeps asks nothing', async () => {
    const asks = await page.evaluate(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; });
    assert.equal(asks, FROM_DISK);
  });

  await step('page fits a laptop screen without sideways scrolling', async () => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.click('nav button[data-view=requirements]');
    const over = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    assert.equal(over, false);
  });

  /* ---------- build step 2 slice 2: agreements, invite, vendor form, import ---------- */
  await step('settings take the contact shown on vendor forms', async () => {
    await page.click('nav button[data-view=settings]');
    await page.fill('#s-contact-email', 'ap@samplefacilities.example');
    await page.fill('#s-contact-phone', '(555) 010-0142');
    await page.click('#save-settings');
    await page.locator('.banner.ok', { hasText: 'Settings saved' }).waitFor();
  });

  await step('an agreement saves as version 1 with a check code', async () => {
    await page.click('nav button[data-view=agreements]');
    await page.fill('#ag-name', 'Site safety rules');
    await page.fill('#ag-text', 'SAMPLE. Made-up rules.\n1. Check in at the front office.');
    await page.click('#ag-save');
    await page.locator('.banner.ok', { hasText: 'Site safety rules saved as version 1' }).waitFor();
    await page.locator('#ag-list td', { hasText: 'Site safety rules' }).waitFor();
  });

  let passphrase;
  await step('invite makes a vendor form, a passphrase and a folder in 1 New', async () => {
    await page.click('nav button[data-view=invite]');
    assert.equal(await page.locator('#inv-type option[value=motor-carrier]').isDisabled(), true, 'locked types can not be invited');
    await page.click('#create-form');
    await page.locator('.banner.bad', { hasText: 'Enter the vendor name' }).waitFor();
    assert.deepEqual(await page.locator('#inv-group option').evaluateAll(o => o.map(x => x.value)), ['service-provider-tier-1', 'service-provider-tier-2'], 'only decided groups that ask for insurance');
    /* Which tier: a plain note for the picked tier, and every tier side by side, also ones not set up yet. */
    await page.locator('#inv-tier-note', { hasText: 'Remote IT support' }).waitFor();
    await page.selectOption('#inv-group', 'service-provider-tier-2');
    await page.locator('#inv-tier-note', { hasText: 'Janitorial' }).waitFor();
    await page.click('#inv-tier-compare summary');
    assert.deepEqual(await page.locator('#inv-tier-compare .tier').evaluateAll(r => r.map(x => x.dataset.tier)),
      ['service-provider-tier-1', 'service-provider-tier-2', 'service-provider-tier-3']);
    await page.locator('#inv-tier-compare .tier[data-tier=service-provider-tier-3]', { hasText: 'We do not hire high-hazard contractors.' }).waitFor();
    await page.locator('#inv-tier-compare li', { hasText: 'riskiest thing' }).waitFor();
    await page.fill('#inv-name', 'Sample HVAC Co');
    await page.fill('#inv-email', 'office@samplehvac.example');
    await page.click('#create-form');
    passphrase = (await page.textContent('#passphrase')).trim();
    assert.match(passphrase, /^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    const form = await downloaded(page, () => page.click('#download-form'));
    assert.equal(form.name, 'V-0001 Sample HVAC Co vendor form.html');
    formHtml = form.bytes.toString('utf8');
    assert.ok(formHtml.includes('Sample HVAC Co') && formHtml.includes('Site safety rules'));
    assert.equal(formHtml.includes(passphrase), false, 'the passphrase is never in the form');
    assert.ok(formHtml.includes('Sample Facilities Co, its officers and employees are additional insureds on general liability (ongoing and completed work) and auto liability'), 'sample certificate wording built from Tier 2');
    assert.ok(formHtml.includes('$5M each occ.'), 'the edited umbrella target is on the sample');
    const t = await page.evaluate(async () => {
      const root = await window.__demoRoot();
      const n = []; for await (const [k] of (await root.getDirectoryHandle('1 New')).entries()) n.push(k);
      const i = []; for await (const [k] of (await root.getDirectoryHandle('invites')).entries()) i.push(k);
      return { n, i };
    });
    assert.deepEqual(t.n, ['V-0001 Sample HVAC Co']);
    const group = await page.evaluate(async () => {
      const root = await window.__demoRoot();
      const log = await (await (await root.getDirectoryHandle('1 New')).getDirectoryHandle('V-0001 Sample HVAC Co')).getDirectoryHandle('log');
      for await (const [, fh] of log.entries()) { const e = JSON.parse(await (await fh.getFile()).text()); if (e.type === 'invited') return e.requirementsGroup; }
    });
    assert.equal(group, 'service-provider-tier-2', 'the invite records which requirements the sample came from');
    assert.deepEqual(t.i, ['V-0001 Sample HVAC Co vendor form.html']);
  });

  let submission, vendorCode;
  await step('vendor form on a phone: checks each step, never saves the tax id, downloads a locked file', async () => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, acceptDownloads: true });
    const f = await ctx.newPage(); watch(f, 'vendor form');
    await f.addInitScript(STRAY);
    /* Every step has to fit the phone: before each Next, nothing sits past the right edge and the page doesn't scroll sideways. */
    const edgeProblems = [];
    const fClick = f.click.bind(f);
    f.click = async (sel, o) => {
      if (sel === '#next') {
        const found = await f.evaluate(() => {
          const vw = document.documentElement.clientWidth, out = [];
          const where = ((document.querySelector('main h2') || document.querySelector('h1') || {}).textContent || '').trim();
          if (document.documentElement.scrollWidth > vw + 1) out.push(where + ': page scrolls sideways');
          for (const e of document.querySelectorAll('body *')) {
            const r = e.getBoundingClientRect();
            if (!r.width || !r.height || getComputedStyle(e).visibility === 'hidden') continue;
            const own = [...e.childNodes].filter(n => n.nodeType === 3 && n.textContent.trim()).map(n => n.textContent.trim()).join(' ').slice(0, 60);
            if (r.right > vw + 1 && (own || ['input', 'textarea', 'select', 'button'].includes(e.tagName.toLowerCase()))) out.push(where + ': past the edge "' + (own || e.id) + '"');
          }
          return out;
        });
        edgeProblems.push(...found);
      }
      return fClick(sel, o);
    };
    await f.goto(url + 'form.html');
    await f.locator('h1', { hasText: 'Welcome, Sample HVAC Co' }).waitFor();
    await f.locator('p', { hasText: 'Take your time; you can stop and pick up where you left off.' }).waitFor();
    assert.ok(!/minutes/i.test(await f.locator('#step').innerText()), 'welcome gives no time estimate');
    await f.locator('.banner.info p', { hasText: 'Call Sample Facilities Co at (555) 010-0142' }).waitFor();
    await f.click('#next');
    await f.click('#next');
    await f.locator('[role=alert]', { hasText: 'Fix these 4 before you go on' }).waitFor();
    assert.equal(await f.getAttribute('#legalName', 'aria-invalid'), 'true');
    await f.fill('#legalName', 'Sample HVAC Co LLC');
    await f.selectOption('#entityType', 'llc');
    await f.fill('#physicalAddress', '100 Sample Way, Anytown, CA 90000');
    await f.check('#remitSame');
    await f.click('#next');
    /* Contacts: type the main contact once, then reuse them. Safety does not apply, with a reason. */
    await f.locator('h2', { hasText: 'Main contact (usually the owner)' }).waitFor();
    await f.fill('#c-primary-name', 'Sam Example');
    await f.fill('#c-primary-phone', '(555) 010-0110');
    await f.fill('#c-primary-email', 'sam@samplehvac.example');
    assert.deepEqual(await f.locator('#c-ar-who option').evaluateAll(o => o.map(x => x.value)), ['other', 'same:primary'], 'no Not applicable for accounts receivable');
    await f.focus('#c-ar-who');
    await f.selectOption('#c-ar-who', 'same:primary');
    await f.locator('#c-ar-using', { hasText: 'Using Main contact: Sam Example, (555) 010-0110' }).waitFor();
    assert.equal(await f.locator('#c-ar-name').count(), 0, 'fields fold away');
    assert.equal(await f.evaluate(() => document.activeElement.id), 'c-ar-who', 'focus stays on the choice after the redraw');
    await f.fill('#c-primary-phone', '(555) 010-0119');
    await f.locator('#c-ar-using', { hasText: '(555) 010-0119' }).waitFor();
    await f.fill('#c-primary-phone', '(555) 010-0110');
    await f.selectOption('#c-safety-who', 'na');
    await f.selectOption('#c-emergency-who', 'same:primary');
    await f.selectOption('#c-banking-who', 'same:primary');
    {
      const problems = await f.evaluate(() => {
        const out = [];
        for (const el of document.querySelectorAll('input,select,textarea')) if (!(el.labels && el.labels.length)) out.push('no label: ' + el.id);
        for (const el of document.querySelectorAll('button,a[href],input[type=checkbox],input[type=radio]')) {
          const r = el.getBoundingClientRect(); if (r.width && (r.width < 24 || r.height < 24)) out.push('small target: ' + el.id);
        }
        if (document.documentElement.scrollWidth > window.innerWidth) out.push('sideways scroll');
        return out;
      });
      assert.deepEqual(problems, [], 'contacts step basics');
    }
    await f.click('#next');
    await f.locator('[role=alert]', { hasText: 'Safety contact: say why it does not apply.' }).waitFor();
    await f.locator('[role=alert] a[href="#c-safety-na-reason"]').click();
    assert.equal(await f.evaluate(() => document.activeElement.id), 'c-safety-na-reason', 'error link goes to the reason field');
    await f.fill('#c-safety-na-reason', 'We do no work on your site.');
    await f.click('#next');
    await f.fill('#nameOnReturn', 'Sample HVAC Co LLC');
    await f.selectOption('#classification', 'llc');
    await f.fill('#tin', '12-3456789');
    await f.setInputFiles('#w9-file', { name: 'w9 signed.pdf', mimeType: 'application/pdf', buffer: fakePdf });
    await f.locator('#w9-file-status', { hasText: 'Attached' }).waitFor();
    await f.click('#next');
    const stored = await f.evaluate(() => Object.values(localStorage).join(' '));
    assert.equal(stored.includes('3456789'), false, 'tax id never autosaved');
    await f.click('#method-ach');
    await f.waitForFunction(() => getComputedStyle(document.querySelector('#method-ach').closest('label')).backgroundColor === 'rgb(227, 241, 245)', null, { timeout: 5000 });   // the picked choice is filled
    await f.fill('#bankName', 'Sample Bank');
    await f.fill('#last4', '4417');
    await f.click('#next');
    /* Insurance: COI needed; a coverage that differs gets a note the reviewer reads. */
    await f.locator('#step-title', { hasText: 'Insurance' }).waitFor();
    await f.locator('.lbl', { hasText: 'Step 6 of 10: Insurance' }).waitFor();
    await f.click('#next');
    await f.locator('[role=alert]', { hasText: 'certificate of insurance' }).waitFor();
    await f.setInputFiles('#coi-file', { name: 'coi 2026.pdf', mimeType: 'application/pdf', buffer: fakePdf });
    await f.locator('#coi-file-status', { hasText: 'Attached' }).waitFor();
    const line = await f.locator('.cover').last().getAttribute('data-line');
    await f.click('#note-' + line + '-open');
    await f.locator('legend', { hasText: 'Different from what we asked for? Add a note.' }).waitFor();
    await f.locator('#note-thanks', { hasText: 'Thanks for letting us know.' }).waitFor();
    await f.click('#next');
    await f.locator('[role=alert]', { hasText: 'Fix these 2 before you go on' }).waitFor();
    await f.check('#note-' + line + '-not-required');
    await f.fill('#note-' + line + '-explain', 'Sole owner, no employees.');
    await f.click('#next');
    await f.click('#next');
    await f.locator('[role=alert]', { hasText: 'Site safety rules' }).waitFor();
    await f.check('#ag-site-safety-rules');
    await f.click('#next');
    await f.locator('dd', { hasText: 'EIN ending 6789' }).waitFor();
    assert.equal(await f.inputValue('#sign-name'), 'Sam Example', 'signer name comes from the main contact');
    await f.fill('#sign-name', 'Sam Example');
    await f.locator('dd', { hasText: 'COI attached, 1 note' }).waitFor();
    await f.fill('#sign-title', 'Owner');
    await f.check('#consent');
    await f.check('#intent');
    await f.click('#next');
    /* Final copy: everything the company gets, with Edit links and the file size. */
    await f.locator('#step-title', { hasText: 'Check your final copy' }).waitFor();
    await f.locator('[data-part=insurance]', { hasText: 'Note on' }).waitFor();
    await f.locator('#size-note', { hasText: 'Small enough to email' }).waitFor();
    assert.equal((await f.textContent('#next')).trim(), 'Looks right. Lock and download');
    await f.click('[data-part=business] .edit');
    await f.locator('#step-title', { hasText: 'Your business' }).waitFor();
    for (let i = 0; i < 7; i++) await f.click('#next');
    await f.locator('#step-title', { hasText: 'Check your final copy' }).waitFor();
    await f.click('#next');
    /* Codex review: a resumed form loses its attachments and tax ID, so download must send the vendor back. */
    await f.reload();
    await f.locator('#resume', { hasText: 'step 9 of 10, Final copy' }).waitFor();
    await f.click('#next');
    await f.locator('#step-title', { hasText: 'Check your final copy' }).waitFor();
    await f.click('#next');
    /* Download lists what the reload lost and hides the passphrase until it is back. */
    await f.locator('#finish-tax').waitFor();
    await f.locator('#finish-insurance').waitFor();
    assert.equal(await f.locator('#passphrase').count(), 0, 'no passphrase field while a step is unfinished');
    await f.click('#finish-tax');
    await f.locator('#step-title', { hasText: 'Tax' }).waitFor();
    await f.fill('#tin', '12-3456789');
    await f.setInputFiles('#w9-file', { name: 'w9 signed.pdf', mimeType: 'application/pdf', buffer: fakePdf });
    await f.locator('#w9-file-status', { hasText: 'Attached' }).waitFor();
    await f.click('#next');
    await f.click('#next');
    await f.locator('#step-title', { hasText: 'Insurance' }).waitFor();
    await f.click('#next');
    await f.locator('[role=alert]', { hasText: 'certificate of insurance' }).waitFor();
    await f.setInputFiles('#coi-file', { name: 'coi 2026.pdf', mimeType: 'application/pdf', buffer: fakePdf });
    await f.locator('#coi-file-status', { hasText: 'Attached' }).waitFor();
    for (let i = 0; i < 3; i++) await f.click('#next');
    await f.locator('#step-title', { hasText: 'Check your final copy' }).waitFor();
    await f.click('#next');
    await f.fill('#passphrase', 'WRONG');
    await f.click('#build');
    await f.locator('#passphrase-err', { hasText: '12-character' }).waitFor();
    await f.fill('#passphrase', passphrase.toLowerCase());
    submission = await downloaded(f, () => f.click('#build'));
    assert.equal(submission.name, 'V-0001 Sample HVAC Co LLC submission.visub');
    assert.equal(submission.bytes.subarray(0, 7).toString(), 'VISUB1\n');
    assert.equal(submission.bytes.includes(Buffer.from('Sample Bank')), false, 'contents are locked');
    vendorCode = (await f.textContent('#check-code')).trim();
    assert.equal(await f.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('vi.form.')).length), 0, 'saved progress cleared after download');

    assert.deepEqual([...new Set(edgeProblems)], [], 'every vendor form step fits a 390 pixel phone');
    /* Accessibility basics (review fix 8, WCAG 2.2 AA target): labels, target size, no sideways scroll. */
    await f.goto(url + 'form.html');
    for (let i = 0; i < 3; i++) {
      const problems = await f.evaluate(() => {
        const out = [];
        for (const el of document.querySelectorAll('input,select,textarea')) {
          if (el.type === 'hidden') continue;
          const named = (el.labels && el.labels.length) || el.getAttribute('aria-label') || el.closest('label');
          if (!named) out.push('no label: ' + (el.id || el.name));
        }
        for (const el of document.querySelectorAll('button,a[href],input[type=checkbox],input[type=radio]')) {
          const r = el.getBoundingClientRect();
          if (r.width && (r.width < 24 || r.height < 24)) out.push('small target: ' + (el.id || el.textContent.trim().slice(0, 20)));
        }
        if (document.documentElement.scrollWidth > window.innerWidth) out.push('sideways scroll');
        if (document.body.innerText.includes('[object ')) out.push('stray object text');
        return out;
      });
      assert.deepEqual(problems, [], 'step ' + i);
      await f.click('#next').catch(() => {});
    }
    await ctx.close();
  });

  await step('vendor help on a phone: plain terms, the sample certificate and a download for the agent', async () => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, acceptDownloads: true });
    const f = await ctx.newPage(); watch(f, 'vendor help');
    await f.goto(url + 'form.html');
    await f.locator('h1', { hasText: 'Welcome, Sample HVAC Co' }).waitFor();
    const box = await f.locator('#help-btn').boundingBox();
    assert.ok(box.height >= 24 && box.width >= 24, 'help button is a 24px target');
    await f.click('#help-btn');
    await f.locator('dialog#help[open]').waitFor();
    assert.equal(await f.evaluate(() => document.activeElement.id), 'help-title', 'focus moves to the help heading');
    await f.locator('#help h2', { hasText: 'Additional insured' }).waitFor();
    await f.getByText('Adds Sample Facilities Co to your policy').waitFor();
    await f.click('#help-sample');
    await f.locator('#help-title', { hasText: 'Sample certificate' }).waitFor();
    const coi = await f.locator('#help .coi').innerText();
    assert.match(coi, /PROOF OF INSURANCE/);
    assert.match(coi, /Sample Facilities Co, its officers and employees are additional insureds/);
    assert.match(coi, /\$5M each occ\./);
    assert.match(coi, /not an ACORD form/);
    await f.getByText('Attach these with the certificate').waitFor();
    await f.getByText('Usually sent back').waitFor();
    const over = await f.evaluate(() => { const d = document.querySelector('#help'); return d.scrollWidth > d.clientWidth + 1; });
    assert.equal(over, false, 'sample fits a phone without sideways scrolling');
    const dl = await downloaded(f, () => f.click('#help-download'));
    assert.equal(dl.name, 'Sample certificate for Sample Facilities Co.html');
    const text = dl.bytes.toString('utf8');
    assert.ok(text.includes('additional insureds') && text.includes('SAMPLE') && !/<script/i.test(text));
    await f.keyboard.press('Escape');
    await f.locator('dialog#help[open]').waitFor({ state: 'detached' });
    assert.equal(await f.evaluate(() => document.activeElement.id), 'help-btn', 'focus goes back to the help button');
    await f.locator('h1', { hasText: 'Welcome, Sample HVAC Co' }).waitFor();

    /* The ? under each step's heading opens only that step's notes. */
    const q = await f.locator('#step-help').boundingBox();
    assert.ok(q.height >= 44, 'step help is a big tap target');
    await f.click('#step-help');
    await f.locator('#help-title', { hasText: 'Help: Welcome' }).waitFor();
    await f.locator('#help h2', { hasText: 'Passphrase' }).waitFor();
    await f.click('#help-close');
    await f.locator('dialog#help[open]').waitFor({ state: 'detached' });
    assert.equal(await f.evaluate(() => document.activeElement.id), 'step-help', 'focus goes back to the step help button');
    await f.click('#next');
    await f.locator('h1', { hasText: 'Your business' }).waitFor();
    await f.click('#step-help');
    await f.locator('#help-title', { hasText: 'Help: Your business' }).waitFor();
    await f.locator('#help h2', { hasText: 'Legal name' }).waitFor();
    await f.click('#help-all');
    await f.locator('#help-title', { hasText: 'What this means' }).waitFor();
    await f.keyboard.press('Escape');
    await ctx.close();
  });

  await step('reviewer help: topics, search and a sample certificate preview from the accepted requirements', async () => {
    await page.click('nav button[data-view=help]');
    await page.locator('#help-topic', { hasText: 'Getting started' }).waitFor();
    await page.fill('#help-search', 'subrogation');
    await page.locator('#help-topic', { hasText: 'Insurance terms' }).waitFor();
    assert.deepEqual(await page.locator('#terms-table tbody th').allTextContents(), ['Waiver of subrogation']);
    await page.fill('#help-search', 'roofing');
    await page.locator('#help-topic', { hasText: 'Which tier?' }).waitFor();
    await page.locator('#tiers-table tr', { hasText: 'Tier 3' }).waitFor();
    await page.fill('#help-search', 'zzzz');
    await page.locator('#help-none').waitFor();
    await page.fill('#help-search', '');
    await page.getByRole('button', { name: 'Sample certificate', exact: true }).click();
    assert.deepEqual(await page.locator('#sample-group option').evaluateAll(o => o.map(x => x.value)), ['service-provider-tier-1', 'service-provider-tier-2']);
    await page.selectOption('#sample-group', 'service-provider-tier-2');
    await page.locator('#sample-preview', { hasText: '$5M each occ.' }).waitFor();
    await page.locator('#sample-preview', { hasText: 'Sample Facilities Co, its officers' }).waitFor();
    const dl = await downloaded(page, () => page.click('#sample-download'));
    assert.equal(dl.name, 'Sample certificate service-provider-tier-2.html');
    const over = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    assert.equal(over, false, 'help fits a laptop screen');
  });

  await step('save your spot: progress stays on the device, reopens on Welcome back, and Start over erases it', async () => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const f = await ctx.newPage(); watch(f, 'save your spot');
    await f.addInitScript(STRAY);
    await f.goto(url + 'form.html');
    await f.click('#next');
    await f.fill('#legalName', 'Sample Plumbing LLC');
    await f.locator('#saved-note', { hasText: 'Saved on this device' }).waitFor();
    await f.reload();
    await f.locator('h1', { hasText: 'Welcome back, Sample HVAC Co' }).waitFor();
    await f.locator('#resume', { hasText: 'step 2 of 10, Your business' }).waitFor();
    assert.equal((await f.textContent('#next')).trim(), 'Continue where I left off');
    await f.click('#next');
    assert.equal(await f.inputValue('#legalName'), 'Sample Plumbing LLC');
    await f.reload();
    f.once('dialog', d => d.accept());
    await f.click('#start-over');
    await f.locator('h1', { hasText: 'Welcome, Sample HVAC Co' }).waitFor();
    assert.equal(await f.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('vi.form.')).length), 0, 'start over erases the saved answers');
    await ctx.close();
  });

  await step('skip for now: skip Tax with a reason, Review shows it, Download waits until Tax is finished', async () => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, acceptDownloads: true });
    const f = await ctx.newPage(); watch(f, 'skip for now');
    await f.goto(url + 'form.html');
    await f.click('#next');
    await f.fill('#legalName', 'Sample HVAC Co LLC');
    await f.selectOption('#entityType', 'llc');
    await f.fill('#physicalAddress', '100 Sample Way, Anytown, CA 90000');
    await f.check('#remitSame');
    await f.click('#next');
    await f.fill('#c-primary-name', 'Sam Example');
    await f.fill('#c-primary-phone', '(555) 010-0110');
    await f.fill('#c-primary-email', 'sam@samplehvac.example');
    for (const r of ['ar', 'safety', 'emergency', 'banking']) await f.selectOption(`#c-${r}-who`, 'same:primary');
    await f.click('#next');
    await f.locator('h1', { hasText: 'Tax (W-9)' }).waitFor();
    await f.click('#next');
    await f.locator('[role=alert]', { hasText: 'Skip it for now' }).waitFor();
    await f.locator('#skip-box h2', { hasText: "Can't finish this now?" }).waitFor();
    await f.locator('[role=alert] a[href="#skip-reason"]').click();
    assert.equal(await f.evaluate(() => document.activeElement.id), 'skip-reason', 'the skip link goes to the reason');
    await f.click('#skip-btn');
    await f.locator('#skip-reason-err', { hasText: 'Say why' }).waitFor();
    assert.equal(await f.getAttribute('#skip-reason', 'aria-invalid'), 'true');
    await f.fill('#skip-reason', 'Waiting on the signed W-9');
    await f.click('#skip-btn');
    await f.locator('h1', { hasText: 'Payment' }).waitFor();
    await f.locator('#to-finish', { hasText: '1 step to finish' }).waitFor();
    const stored = JSON.parse(await f.evaluate(() => Object.entries(localStorage).find(([k]) => k.startsWith('vi.form.'))[1]));
    assert.equal(stored.skipped.tax.reason, 'Waiting on the signed W-9', 'the skip note autosaves');
    await f.click('#method-check');
    await f.click('#next');
    await f.locator('h1', { hasText: 'Insurance' }).waitFor();
    await f.setInputFiles('#coi-file', { name: 'coi 2026.pdf', mimeType: 'application/pdf', buffer: fakePdf });
    await f.locator('#coi-file-status', { hasText: 'Attached' }).waitFor();
    await f.click('#next');
    await f.check('#ag-site-safety-rules');
    await f.click('#next');
    await f.locator('h1', { hasText: 'Review and sign' }).waitFor();
    await f.locator('#unfinished', { hasText: 'Skipped: Waiting on the signed W-9.' }).waitFor();
    await f.locator('#unfinished', { hasText: 'never saved on this device' }).waitFor();
    await f.locator('dt:has-text("Tax ID") + dd', { hasText: 'Not finished' }).waitFor();
    await f.fill('#sign-title', 'Owner');
    await f.check('#consent');
    await f.check('#intent');
    await f.click('#next');
    await f.locator('#step-title', { hasText: 'Check your final copy' }).waitFor();
    await f.click('#next');
    await f.locator('h1', { hasText: 'Download and send' }).waitFor();
    assert.equal(await f.locator('#passphrase').count(), 0, 'no passphrase field while a step is unfinished');
    assert.equal(await f.locator('#build').count(), 0, 'no Download button while a step is unfinished');
    await f.click('#finish-tax');
    await f.locator('h1', { hasText: 'Tax (W-9)' }).waitFor();
    assert.equal(await f.evaluate(() => document.activeElement.id), 'step-title', 'focus moves to the step heading');
    await f.locator('#skipped-note', { hasText: 'You skipped this step: Waiting on the signed W-9.' }).waitFor();
    await f.fill('#nameOnReturn', 'Sample HVAC Co LLC');
    await f.selectOption('#classification', 'llc');
    await f.fill('#tin', '12-3456789');
    await f.setInputFiles('#w9-file', { name: 'w9 signed.pdf', mimeType: 'application/pdf', buffer: fakePdf });
    await f.locator('#w9-file-status', { hasText: 'Attached' }).waitFor();
    await f.click('#next');
    await f.locator('h1', { hasText: 'Payment' }).waitFor();
    assert.equal(await f.locator('#to-finish').count(), 0, 'nothing left to finish');
    await f.click('#next');
    await f.click('#next');
    await f.click('#next');
    await f.locator('h1', { hasText: 'Review and sign' }).waitFor();
    assert.equal(await f.locator('#unfinished').count(), 0, 'banner gone once Tax is finished');
    await f.locator('dd', { hasText: 'EIN ending 6789' }).waitFor();
    await f.click('#next');
    await f.locator('#step-title', { hasText: 'Check your final copy' }).waitFor();
    await f.click('#next');
    await f.fill('#passphrase', passphrase);
    const dl = await downloaded(f, () => f.click('#build'));
    assert.equal(dl.name, 'V-0001 Sample HVAC Co LLC submission.visub');
    assert.equal(dl.bytes.subarray(0, 7).toString(), 'VISUB1\n');
    await ctx.close();
  });

  await step('import unlocks the file, matches every check code and saves to the vendor folder', async () => {
    await page.click('nav button[data-view=import]');
    await page.setInputFiles('#imp-file', { name: submission.name, mimeType: 'application/octet-stream', buffer: submission.bytes });
    await page.locator('.banner.info', { hasText: 'Passphrase filled in' }).waitFor();
    await page.click('#unlock');
    await page.locator('.banner.ok', { hasText: 'file check codes match' }).waitFor();
    assert.equal((await page.textContent('#imp-code')).trim(), vendorCode, 'reviewer sees the same check code as the vendor');
    await page.locator('#own-checks li[data-check=form]', { hasText: 'This is the form you sent, unchanged.' }).waitFor();
    await page.locator('#own-checks li[data-check="agreement:site-safety-rules"]', { hasText: 'matches your version 1' }).waitFor();
    await page.locator('#own-checks li[data-check=insurance]', { hasText: 'never to anything in their file' }).waitFor();
    assert.equal(await page.locator('#tamper-flag').count(), 0);
    await page.click('#save-import');
    await page.locator('h1', { hasText: 'V-0001 Sample HVAC Co' }).waitFor();
    await page.locator('.chip', { hasText: 'Submitted' }).first().waitFor();
    await page.locator('dd', { hasText: 'EIN ending 6789' }).waitFor();
    assert.equal(await page.evaluate(() => document.body.innerText.includes('[object ')), false, 'no stray object text');
    /* What's missing names each gap from fixed rules; this vendor used one phone number for every contact. */
    await page.locator('#gaps h3', { hasText: "What's missing (2)" }).waitFor();
    assert.equal(await page.textContent('#gaps li[data-gap=emergency-phone]'), '24-hour emergency number is the same as the main number.');
    assert.match(await page.textContent('#gaps li[data-gap=insurance-note]'), /different from what you asked for\. Vendor says not required for their business: "Sole owner, no employees\."\. Your call\./);
    await page.locator('#gaps', { hasText: 'the final call is yours' }).waitFor();
    const files = await page.evaluate(async () => {
      const root = await window.__demoRoot();
      const v = await (await root.getDirectoryHandle('1 New')).getDirectoryHandle('V-0001 Sample HVAC Co');
      const list = async (d) => { const n = []; for await (const [k] of d.entries()) n.push(k); return n.sort(); };
      const docs = await list(await v.getDirectoryHandle('documents'));
      const subs = await list(await v.getDirectoryHandle('submissions'));
      const vj = await (await (await v.getFileHandle('vendor.json')).getFile()).text();
      const top = await list(root);
      return { docs, subs, vj, top };
    });
    assert.ok(files.docs.some(n => /w9\.pdf$/.test(n)), files.docs.join(','));
    assert.ok(files.subs.some(n => /submission\.visub$/.test(n)));
    assert.equal(files.vj.includes('3456789'), false, 'vendor.json keeps the last 4 only');
    const out = await page.evaluate(async () => {
      const root = await window.__demoRoot();
      const v = await (await root.getDirectoryHandle('1 New')).getDirectoryHandle('V-0001 Sample HVAC Co');
      const read = async (dir, re) => { const d = await v.getDirectoryHandle(dir); for await (const [k, h] of d.entries()) if (re.test(k)) return (await h.getFile()).text(); };
      return { sub: JSON.parse(await read('submissions', /submission\.json$/)), summary: await read('documents', /summary\.html$/), vj: JSON.parse(await (await (await v.getFileHandle('vendor.json')).getFile()).text()) };
    });
    const sam = { name: 'Sam Example', phone: '(555) 010-0110', email: 'sam@samplehvac.example' };
    assert.deepEqual(out.sub.contacts.primary, sam);
    for (const r of ['ar', 'emergency', 'banking']) assert.deepEqual(out.sub.contacts[r], Object.assign({ sameAs: 'primary' }, sam), r + ' resolved to real values');
    assert.deepEqual(out.sub.contacts.safety, { na: true, naReason: 'We do no work on your site.' });
    assert.equal(out.vj.latest.bankingPhone, '(555) 010-0110', 'bank callback number comes through');
    assert.ok(out.summary.includes('Same as Main contact: Sam Example, (555) 010-0110'), 'summary says same as');
    assert.ok(out.summary.includes('N/A: We do no work on your site.'), 'summary shows the reason');
    assert.ok(files.top.includes('Vendor Register.xlsx'));
  });

  await step('import refuses a wrong passphrase', async () => {
    await page.click('nav button[data-view=import]');
    await page.setInputFiles('#imp-file', { name: submission.name, mimeType: 'application/octet-stream', buffer: submission.bytes });
    await page.locator('.banner.info').waitFor();
    await page.fill('#imp-pass', 'AAAA-BBBB-CCCC');
    await page.click('#unlock');
    await page.locator('.banner.bad', { hasText: 'does not open this file' }).waitFor();
  });

  await step('a vendor who edits the agreement text gets flagged on import, checked against your own copy', async () => {
    /* A smart vendor unlocks their own file, edits it to claim different agreement text, fixes every check code and locks it again. */
    const SEAL = require('../src/js/seal.js'), Z = require('../src/js/zip.js');
    const opened = await SEAL.open(new Uint8Array(submission.bytes), passphrase);
    const files = Z.unzip(opened.data).filter(e => e.name !== 'manifest.json');
    const sub = JSON.parse(Z.text(files.find(e => e.name === 'submission.json').data));
    sub.agreements[0].shownSha256 = 'f'.repeat(64);
    files.find(e => e.name === 'submission.json').data = Z.bytes(JSON.stringify(sub, null, 2));
    const manifest = { schemaVersion: '1.0', kind: 'vendor-intake/manifest', vendorId: sub.vendorId, createdAt: sub.createdAt, files: [] };
    for (const f of files) manifest.files.push({ name: f.name, size: f.data.length, sha256: await Z.sha256Hex(f.data) });
    const resealed = await SEAL.seal(Z.zip(files.concat({ name: 'manifest.json', data: JSON.stringify(manifest, null, 2) })), passphrase,
      { vendorId: sub.vendorId, formId: sub.formId, createdAt: sub.createdAt }, { iterations: 100000 });
    await page.click('nav button[data-view=import]');
    await page.setInputFiles('#imp-file', { name: submission.name, mimeType: 'application/octet-stream', buffer: Buffer.from(resealed) });
    await page.locator('.banner.info', { hasText: 'Passphrase filled in' }).waitFor();
    await page.click('#unlock');
    await page.locator('.banner.ok', { hasText: 'file check codes match' }).waitFor();
    await page.locator('#own-checks li.bad[data-check="agreement:site-safety-rules"]', { hasText: "doesn't match your version 1" }).waitFor();
    await page.locator('#tamper-flag', { hasText: "doesn't match your records" }).waitFor();
    await page.locator('#own-checks li[data-check=form]', { hasText: 'unchanged' }).waitFor();
  });

  await step('start review moves the vendor folder to 2 In Progress', async () => {
    await page.click('nav button[data-view=home]');
    await page.locator('[data-vendor=V-0001] button').first().click();
    await page.click('#start-review');
    await page.locator('.banner.ok', { hasText: 'moved to 2 In Progress' }).waitFor();
    /* The COI check starts on the tier the vendor was invited under, and says so. */
    await page.click('#coi-open');
    assert.equal(await page.inputValue('#coi-group'), 'service-provider-tier-2', 'tier comes from the invite');
    await page.locator('#coi-group-from', { hasText: "tier on the vendor's invite" }).waitFor();
    await page.locator('#coi-tier-note', { hasText: 'Janitorial' }).waitFor();
    await page.selectOption('#coi-group', 'service-provider-tier-1');
    assert.equal((await page.textContent('#coi-group-from')).trim(), '', 'note goes away when the reviewer picks another tier');
    const where = await page.evaluate(async () => {
      const root = await window.__demoRoot();
      const n = async f => { const a = []; for await (const [k] of (await root.getDirectoryHandle(f)).entries()) a.push(k); return a; };
      return { neu: await n('1 New'), prog: await n('2 In Progress'), locks: await n('_locks') };
    });
    assert.deepEqual(where.neu, []);
    assert.deepEqual(where.prog, ['V-0001 Sample HVAC Co']);
    assert.deepEqual(where.locks, ['V-0001.json'], 'opening the vendor took the review lock');
    await page.click('text=Back to vendors');
    await page.click('[data-tab="2 In Progress"]');
    await page.locator('[data-vendor=V-0001]').waitFor();
  });

  await step('changing an agreement flags vendors who agreed to the old version', async () => {
    await page.click('nav button[data-view=agreements]');
    await page.selectOption('#ag-which', 'site-safety-rules');
    await page.fill('#ag-text', 'SAMPLE. Made-up rules, version 2.');
    await page.click('#ag-save');
    await page.locator('.banner.ok', { hasText: 'saved as version 2' }).waitFor();
    await page.click('nav button[data-view=home]');
    await page.click('[data-tab="2 In Progress"]');
    await page.locator('[data-vendor=V-0001] .chip', { hasText: 'Agreement changed' }).waitFor();
  });

  await step('a tier set aside after the invite: Import no longer says insurance is compared', async () => {
    await page.click('nav button[data-view=requirements]');
    await page.click('[data-group=service-provider-tier-2]');
    await page.fill('#dec-reason', 'We no longer hire medium-hazard contractors.');
    await page.click('#not-required');
    await page.locator('.banner.ok', { hasText: 'Marked not required: Service provider, Tier 2 Medium hazard' }).waitFor();
    await page.click('nav button[data-view=import]');
    await page.setInputFiles('#imp-file', { name: submission.name, mimeType: 'application/octet-stream', buffer: submission.bytes });
    await page.locator('.banner.info', { hasText: 'Passphrase filled in' }).waitFor();
    await page.click('#unlock');
    await page.locator('#own-checks li[data-check=form]').waitFor();
    assert.equal(await page.locator('#own-checks li[data-check=insurance]').count(), 0, 'the tier this form was made from asks for nothing now');
  });

  /* ---------- a second, fresh demo: sample vendors, aging, bank change, locks, hand-moved folders ---------- */
  await step('sample vendors, stale invite chip, bank change callback and second-person approval', async () => {
    const ctx = await browser.newContext({ acceptDownloads: true });
    const p = await ctx.newPage(); watch(p, 'demo 2');
    await p.addInitScript(STRAY);
    await p.goto(appUrl + '?demo');
    await p.fill('#company', 'Sample Manufacturing Co');
    await p.fill('#me-name', 'Jane Doe');
    await p.fill('#me-title', 'Office Manager');
    await p.click('#create');
    await p.click('nav button[data-view=home]');
    await p.click('#seed');
    await p.locator('.banner.ok', { hasText: 'five made-up vendors' }).waitFor();
    await p.locator('[data-tab="1 New"] .count', { hasText: '3' }).waitFor();
    await p.locator('[data-tab="2 In Progress"] .count', { hasText: '2' }).waitFor();
    await p.locator('[data-vendor=V-0002] .chip', { hasText: /Invited 4\d days ago/ }).waitFor();
    await p.locator('[data-vendor=V-0001] .chip', { hasText: 'Bank change' }).waitFor();
    assert.equal(await p.locator('[data-vendor=V-0004] .chip', { hasText: 'days ago' }).count(), 0, 'recent invites have no aging chip');

    await p.click('[data-reissue=V-0002]');
    await p.locator('h1', { hasText: 'New vendor form for V-0002' }).waitFor();
    await p.click('text=Back to vendors');
    assert.equal(await p.locator('[data-vendor=V-0002] .chip', { hasText: 'days ago' }).count(), 0, 'a new form resets the aging');

    await p.locator('[data-vendor=V-0001] button').first().click();
    await p.locator('#bank-card').waitFor();
    assert.equal(await p.locator('#cb-number option', { hasText: '(555) 010-0199' }).count(), 0, 'numbers from the new submission are not offered');
    await p.selectOption('#cb-number', '(555) 010-0111');
    await p.fill('#cb-outcome', 'Owner confirmed the new account by phone.');
    await p.click('#log-callback');
    await p.locator('.banner.bad', { hasText: 'number already on file' }).waitFor();
    await p.check('#cb-onfile');
    await p.click('#log-callback');
    await p.locator('.banner.ok', { hasText: 'Callback logged' }).waitFor();
    await p.click('#approve-bank');
    await p.locator('.banner.bad', { hasText: 'second person' }).waitFor();

    await p.click('nav button[data-view=settings]');
    await p.fill('#s-me-name', 'Bob Smith');
    await p.fill('#s-me-title', 'Controller');
    await p.selectOption('#s-me-role', 'approver');
    await p.click('#save-settings');
    await p.click('nav button[data-view=home]');
    await p.locator('[data-vendor=V-0001] button').first().click();
    await p.click('#approve-bank');
    await p.locator('.banner.ok', { hasText: 'Bank change approved' }).waitFor();
    await p.locator('#bank-card .banner.ok', { hasText: 'Approved by Bob Smith' }).waitFor();

    /* COI check: limits, expiry and conditions against the tier, named insured against the W-9. */
    await p.click('#coi-open');
    await p.locator('#coi-card p', { hasText: 'Pick the tier first' }).waitFor();
    await p.fill('#coi-insured', 'Sample HVAC Co');
    await p.click('#coi-save');
    await p.locator('#coi-card .banner.bad', { hasText: 'Pick the tier for this vendor first' }).waitFor();
    await p.selectOption('#coi-group', 'service-provider-tier-1');
    await p.locator('#coi-card .warnnote', { hasText: 'shipped sample requirements' }).waitFor();
    await p.fill('#coi-insured', 'Sample Heating and Air LLC');
    await p.locator('#coi-live .banner.bad', { hasText: "doesn't match the W-9 legal name" }).waitFor();
    const future = new Date(Date.now() + 200 * 86400000).toISOString().slice(0, 10);
    const past = new Date(Date.now() - 5 * 86400000).toISOString().slice(0, 10);
    for (const [line, exp] of [['cgl', future], ['wc-el', past]]) {
      await p.fill('#coi-carrier-' + line, 'Sample Mutual');
      await p.selectOption('#coi-rating-' + line, 'A');
      await p.selectOption('#coi-size-' + line, 'VIII');
      await p.fill('#coi-exp-' + line, exp);
    }
    await p.fill('#coi-lim-cgl-each-occurrence', '1M');
    await p.fill('#coi-lim-cgl-general-aggregate', '1M');
    await p.fill('#coi-lim-cgl-products-completed-ops-aggregate', '2M');
    for (const k of ['el-each-accident', 'el-disease-each-employee', 'el-disease-policy-limit']) await p.fill('#coi-lim-wc-el-' + k, '500k');
    for (const line of ['auto', 'professional', 'umbrella']) await p.selectOption('#coi-applies-' + line, 'no');
    for (const id of await p.$$eval('#coi-card select[id^=coi-cond-]', els => els.map(e => e.id))) await p.selectOption('#' + id, 'yes');
    await p.fill('#coi-cond-notice-of-cancellation', '30');
    await p.locator('#coi-live > .row .chip', { hasText: 'Does not meet' }).waitFor();
    await p.locator('#coi-live td', { hasText: 'General aggregate: $1M is under the $2M minimum.' }).waitFor();
    await p.locator('#coi-live td', { hasText: /Expired \d{4}-/ }).waitFor();
    await p.fill('#coi-insured', 'Sample HVAC Company');
    await p.locator('#coi-live .banner.ok', { hasText: 'matches the W-9 legal name' }).waitFor();
    await p.click('#coi-save');
    await p.locator('.banner', { hasText: 'COI check saved: does not meet' }).waitFor();
    await p.locator('#coi-card > .row .chip', { hasText: 'Does not meet' }).waitFor();
    await p.locator('td', { hasText: /COI checked against Service provider, Tier 1/ }).waitFor();

    /* Someone else is reviewing V-0003: read-only, approver can take over. */
    await p.evaluate(async () => {
      const root = await window.__demoRoot();
      const d = await root.getDirectoryHandle('_locks');
      const w = await (await d.getFileHandle('V-0003.json', { create: true })).createWritable();
      await w.write(JSON.stringify({ vendorId: 'V-0003', name: 'Lee Sample', device: 'other', at: new Date().toISOString() })); await w.close();
    });
    await p.click('text=Back to vendors');
    await p.click('[data-tab="2 In Progress"]');
    await p.locator('[data-vendor=V-0003] td', { hasText: 'Lee Sample is reviewing' }).waitFor();
    await p.locator('[data-vendor=V-0003] button').first().click();
    await p.locator('#coi-card .banner.bad', { hasText: 'different company type' }).waitFor();
    await p.locator('#coi-card td', { hasText: 'Per load: $50k is under the $100k minimum.' }).waitFor();
    await p.locator('#locked', { hasText: 'Lee Sample is reviewing' }).waitFor();
    await p.click('#locked button');
    await p.locator('#locked').waitFor({ state: 'detached' });
    const lockName = await p.evaluate(async () => {
      const root = await window.__demoRoot();
      return JSON.parse(await (await (await (await root.getDirectoryHandle('_locks')).getFileHandle('V-0003.json')).getFile()).text()).name;
    });
    assert.equal(lockName, 'Bob Smith', 'approver took over the lock');

    /* A folder dragged by hand into 4 Complete gets a fix-it note. */
    await p.click('text=Back to vendors');
    await p.locator('#vendors').waitFor();
    await p.evaluate(async () => {
      const root = await window.__demoRoot();
      const v = await (await root.getDirectoryHandle('4 Complete')).getDirectoryHandle('V-0009 Hand Moved Co', { create: true });
      const log = await v.getDirectoryHandle('log', { create: true });
      const w = await (await log.getFileHandle('2026-12-01T00-00-00Z invited.json', { create: true })).createWritable();
      await w.write(JSON.stringify({ type: 'invited', at: '2026-12-01T00:00:00.000Z', vendorId: 'V-0009', vendorName: 'Hand Moved Co', vendorType: 'service-provider', by: { name: 'Jane Doe', title: 'Office Manager' } }));
      await w.close();
    });
    await p.click('nav button[data-view=home]');
    await p.locator('[data-mismatch=V-0009] button', { hasText: 'Move it to 1 New' }).click();
    assert.equal(await p.evaluate(() => document.body.innerText.includes('[object ')), false, 'no stray object text');
    await p.locator('.banner.ok', { hasText: 'V-0009 moved back to 1 New' }).waitFor();
    await p.click('[data-tab="1 New"]');
    await p.locator('[data-vendor=V-0009]').waitFor();

    const reg = await downloaded(p, () => p.click('#register'));
    assert.equal(reg.bytes.subarray(0, 2).toString(), 'PK');
    await ctx.close();
  });

  await step('setup: kind of work sets the risk level, sliders fill in requirements, nothing counts until saved', async () => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const p = await ctx.newPage(); watch(p, 'setup');
    await p.goto(appUrl + '?demo');
    await p.fill('#company', 'Sample Freight Co');
    await p.fill('#me-name', 'John Doe');
    await p.fill('#me-title', 'Risk Manager');
    await p.click('#create');
    await p.locator('#setup-invite').waitFor();
    await p.click('#open-setup');
    await p.locator('h1', { hasText: 'Set your vendor requirements' }).waitFor();
    await p.click('#setup-apply');
    await p.locator('.banner.bad', { hasText: 'Pick the kind of work' }).waitFor();

    await p.check('#work-trucking');
    await p.locator('#risk-level', { hasText: 'Risk level: High' }).waitFor();
    await p.locator('#setup-source', { hasText: 'not a sourced number' }).waitFor();
    assert.equal(await p.textContent('#val-motor-carrier-umbrella'), '$5M', '$5M suggested for trucking');
    assert.equal(await p.textContent('#val-service-provider-tier-1-umbrella'), '$2M', '$5M is for motor carriers only');
    /* The umbrella slider stops at $1M. */
    await p.fill('#sl-motor-carrier-umbrella', '0');
    assert.equal(await p.textContent('#val-motor-carrier-umbrella'), '$1M');
    await p.locator('#setup-group-motor-carrier .setup-marks .floor', { hasText: '$1M floor' }).waitFor();
    /* Careful moves every slider one step up; Balanced brings them back. */
    await p.fill('#tolerance', '0');
    assert.equal(await p.textContent('#val-motor-carrier-umbrella'), '$10M');
    await p.fill('#tolerance', '1');
    assert.equal(await p.textContent('#val-motor-carrier-umbrella'), '$5M');
    await p.fill('#sl-motor-carrier-cargo', '3');
    assert.equal(await p.textContent('#val-motor-carrier-cargo'), '$250k');
    await p.click('#setup-apply');

    /* The sliders fill in the requirements editor. The groups stay samples until someone saves. */
    await p.locator('.banner.ok', { hasText: 'Filled in from Setup for' }).waitFor();
    await p.locator('#from-setup', { hasText: 'Umbrella or excess: $2M target, $1M minimum accepted, now asked for' }).waitFor();
    assert.equal(await p.locator('.groups .chip', { hasText: 'From Setup' }).count(), 4, 'every group with an umbrella line');
    assert.equal(await p.inputValue('#t-umbrella-each-occurrence'), '$2M');
    assert.equal(await p.inputValue('#m-umbrella-each-occurrence'), '$1M');
    assert.equal(await p.inputValue('#req-umbrella'), 'always');
    await p.locator('[data-group=service-provider-tier-1] .chip', { hasText: 'Sample' }).waitFor();
    await p.locator('#accept', { hasText: 'Save edits' }).click();
    await p.locator('.banner.ok', { hasText: 'Next from Setup: Service provider, Tier 2' }).waitFor();
    await p.locator('[data-group=service-provider-tier-1] .chip', { hasText: 'Edited' }).waitFor();
    assert.equal(await p.locator('[data-group=service-provider-tier-1] .chip', { hasText: 'From Setup' }).count(), 0);
    await p.locator('#from-setup').waitFor();
    p.once('dialog', d => d.accept());   // tier 2 still holds unsaved limits from Setup
    await p.click('[data-group=motor-carrier]');
    await p.locator('#from-setup', { hasText: 'Cargo: $250k' }).waitFor();
    await p.locator('[data-line=umbrella] .chip', { hasText: 'RaxaRisk opinion' }).waitFor();

    p.once('dialog', d => d.accept());   // motor carrier still holds unsaved limits from Setup
    await p.click('nav button[data-view=settings]');
    await p.locator('#setup-summary', { hasText: 'Kind of work: Trucking and shipping, risk level high' }).waitFor();
    assert.equal(await p.evaluate(() => document.body.innerText.includes('[object ')), false, 'no stray object text');
    await ctx.close();
  });

  await step('decision: checklist, exception sent to the VP of Operations, needs info, not approved', async () => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
    const p = await ctx.newPage(); watch(p, 'decision');
    await p.goto(appUrl + '?demo');
    await p.fill('#company', 'Sample Manufacturing Co');
    await p.fill('#me-name', 'Jane Doe');
    await p.fill('#me-title', 'Office Manager');
    await p.click('#create');
    await p.click('nav button[data-view=home]');
    await p.click('#seed');
    await p.locator('.banner.ok', { hasText: 'sample Vice President of Operations' }).waitFor();
    await p.click('[data-tab="2 In Progress"]');
    await p.locator('[data-vendor=V-0005] button').first().click();

    /* The checklist sorts what the COI check found. The umbrella counts, and the aggregates are still short. */
    await p.locator('#review-checklist li[data-kind=fail]', { hasText: 'General aggregate' }).first().waitFor();
    await p.locator('#review-checklist', { hasText: 'It suggests. You decide.' }).waitFor();
    await p.locator('#review-checklist li[data-item=scope-of-work]', { hasText: 'scope of work or rate sheet' }).waitFor();
    await p.click('#go-decision');
    await p.locator('h1', { hasText: 'Decision for V-0005 Sample Electric Co' }).waitFor();
    await p.check('#dec-approve');
    assert.equal(await p.isVisible('#dec-exception'), false);
    await p.click('#save-decision');
    await p.locator('#decision .banner.bad', { hasText: 'Pick Approve with exception or Not approved' }).waitFor();

    await p.check('#dec-approve-exception');
    await p.waitForFunction(() => getComputedStyle(document.querySelector('#dec-approve-exception').closest('label')).backgroundColor === 'rgb(227, 241, 245)', null, { timeout: 5000 });   // the picked decision is filled
    await p.locator('#dec-route li', { hasText: 'Vice President of Operations, final say' }).waitFor();
    await p.locator('#dec-foot', { hasText: 'stays in 2 In Progress until the last approver signs' }).waitFor();
    await p.click('#save-decision');
    await p.locator('#decision .banner.bad', { hasText: 'Give the reason for the exception' }).waitFor();
    for (const box of await p.$$('#dec-checks input[type=checkbox]')) await box.check();
    await p.fill('#ex-reason', 'Only licensed electrician the site can get this month.');
    await p.fill('#ex-conditions', 'New COI with $4M aggregate within 60 days.');
    const ends = new Date(Date.now() + 60 * 86400000).toISOString().slice(0, 10);
    await p.fill('#ex-ends', ends);
    await p.check('#sign-confirm');
    await p.click('#save-decision');
    await p.locator('.banner.ok', { hasText: 'Decision saved. It goes to Vice President of Operations next.' }).waitFor();
    await p.locator('#decision-card #route li[data-step="0"]', { hasText: 'waiting' }).waitFor();
    assert.equal(await p.locator('#review-checklist').count(), 0, 'the checklist steps aside while an approver signs');

    /* Jane is a reviewer and made the decision, so she can't sign it. */
    await p.click('#sign-approve');
    await p.locator('#decision-card .banner.bad', { hasText: 'Switch to Approver' }).waitFor();
    await p.click('text=Back to vendors');
    await p.click('[data-tab="2 In Progress"]');
    await p.locator('[data-vendor=V-0005] .chip', { hasText: 'Waiting on Vice President of Operations' }).waitFor();

    await p.click('nav button[data-view=settings]');
    await p.fill('#s-me-name', 'John Doe');
    await p.fill('#s-me-title', 'Vice President of Operations');
    await p.selectOption('#s-me-role', 'approver');
    await p.click('#save-settings');
    await p.locator('.banner.ok', { hasText: 'Settings saved' }).waitFor();
    await p.click('nav button[data-view=home]');
    await p.click('[data-tab="2 In Progress"]');
    await p.locator('[data-vendor=V-0005] button').first().click();
    await p.click('#sign-decline');
    await p.locator('#decision-card .banner.bad', { hasText: 'Say why it is not approved' }).waitFor();
    await p.click('#sign-approve');
    await p.locator('.banner.ok', { hasText: 'Signed. V-0005 is approved with exception and moved to 4 Complete.' }).waitFor();
    await p.locator('#decision-card #route li', { hasText: 'approved by John Doe' }).waitFor();
    await p.locator('#decision-card', { hasText: 'The exception ends ' + ends }).waitFor();

    /* One-page record for the broker, carrier or adjuster: Print or save as PDF puts it up and opens the print dialog. */
    await p.evaluate(() => { window.__printed = 0; window.print = () => { window.__printed++; }; });
    await p.click('#print-record');
    assert.equal(await p.evaluate(() => window.__printed), 1, 'the print dialog opens');
    const rec = p.locator('#decision-record');
    for (const text of ['Sample Manufacturing Co', 'Vendor decision record', 'V-0005', 'Approve with exception', 'Only licensed electrician the site can get this month.',
      'New COI with $4M aggregate within 60 days.', ends, 'What did not meet the requirements', 'General aggregate', 'Certificate of insurance', 'approved by John Doe', 'It suggests. You decide.'])
      assert.ok((await rec.textContent()).includes(text), 'the record shows ' + text);
    assert.equal(await rec.isVisible(), false, 'the record is hidden on screen');
    await p.emulateMedia({ media: 'print' });
    assert.equal(await rec.isVisible(), true, 'the record is what prints');
    assert.equal(await p.locator('main#app').isVisible(), false, 'nothing else prints with it');
    console.log('  record heights (px at 96 per inch, a Letter page holds about 960):', await rec.evaluate(r => [Math.round(r.getBoundingClientRect().height), ...[...r.children].map(c => (c.querySelector('h2') || c).textContent.slice(0, 24) + ' ' + Math.round(c.getBoundingClientRect().height))].join(' | ')));
    const pdf = await p.pdf({ format: 'Letter', printBackground: true, preferCSSPageSize: true });
    const pages = (pdf.toString('latin1').match(/\/Type\s*\/Page(?![s\w])/g) || []).length;
    assert.equal(pages, 1, 'the record fits on one page, got ' + pages);
    if (!FROM_DISK) { mkdirSync('test-results/phone', { recursive: true }); writeFileSync('test-results/phone/decision-record.pdf', pdf); await p.screenshot({ path: 'test-results/phone/decision-record.png', fullPage: true }); }
    await p.emulateMedia({ media: 'screen' });
    await p.evaluate(() => window.dispatchEvent(new Event('afterprint')));
    assert.equal(await rec.count(), 0, 'closing the print dialog takes the record down');
    await p.locator('td', { hasText: 'Approved by Vice President of Operations (approver 1).' }).waitFor();
    await p.click('text=Back to vendors');
    await p.click('[data-tab="4 Complete"]');
    await p.locator('[data-vendor=V-0005] .chip', { hasText: 'Exception ends ' + ends }).waitFor();

    /* Ask for more info keeps the vendor in 2 In Progress, and Review again picks it back up. */
    await p.click('[data-tab="2 In Progress"]');
    await p.locator('[data-vendor=V-0003] button').first().click();
    await p.click('#ask-info');
    await p.locator('#dec-needs-info:checked').waitFor();
    await p.click('#save-decision');
    await p.locator('#decision .banner.bad', { hasText: 'Say what the vendor needs to send' }).waitFor();
    await p.fill('#needs-text', 'A COI showing $100k cargo per load, with the LLC as named insured.');
    await p.click('#save-decision');
    await p.locator('.banner.ok', { hasText: 'Decision saved. V-0003 waits on more info from the vendor.' }).waitFor();
    await p.locator('#decision-card', { hasText: 'Asked the vendor for more info' }).waitFor();
    await p.click('#start-review');
    await p.locator('#review-checklist').waitFor();

    /* Not approved needs a reason and moves the folder to 3 Failed. */
    await p.click('#go-decision');
    await p.check('#dec-not-approved');
    await p.click('#save-decision');
    await p.locator('#decision .banner.bad', { hasText: 'Give the reason it is not approved' }).waitFor();
    await p.fill('#no-reason', 'Cargo limit too low for our loads.');
    await p.click('#save-decision');
    await p.locator('.banner.ok', { hasText: 'moved to 3 Failed' }).waitFor();
    assert.equal(await p.evaluate(() => document.body.innerText.includes('[object ')), false, 'no stray object text');
    await ctx.close();
  });

  await step('reviewer on a phone: what needs you first, quick review, the rest behind Menu', async () => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const p = await ctx.newPage(); watch(p, 'reviewer phone');
    await p.goto(appUrl + '?demo');
    await p.fill('#company', 'Sample Manufacturing Co');
    await p.fill('#me-name', 'Jane Doe');
    await p.fill('#me-title', 'Office Manager');
    await p.click('#create');
    await p.click('#menu-btn');
    assert.equal(await p.getAttribute('#menu-btn', 'aria-expanded'), 'true');
    await p.click('nav button[data-view=home]');
    assert.equal(await p.isVisible('nav button[data-view=invite]'), false, 'menu closes after picking a screen');
    await p.click('#seed');
    await p.locator('#needs-h', { hasText: /vendors? needs? you$/ }).waitFor();
    const head = (await p.locator('#needs-h').textContent()).trim();
    const n = Number(head.split(' ')[0]);
    assert.ok(n >= 2 && /vendors need you/.test(head), head);
    assert.equal(await p.locator('[data-need]').count(), n);
    assert.equal(await p.isVisible('#vendors-card'), false, 'the wide table is hidden on a phone');
    await p.locator('#needs', { hasText: 'Invite, Import and Settings are under Menu' }).waitFor();
    await p.click('#needs-all');
    await p.locator('#needs-all[aria-pressed=true]').waitFor();
    assert.ok(await p.locator('[data-need]').count() > n);
    await p.locator('[data-need=V-0001]').click();
    await p.locator('#gaps h3', { hasText: "What's missing" }).waitFor();
    await p.locator('#gaps li[data-gap=bank-callback]').waitFor();
    assert.equal(await p.locator('.card.more').first().isVisible(), false, 'history waits behind Open the full file');
    await p.click('#open-full');
    await p.locator('.card.more').first().waitFor();
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), false, 'no sideways scroll');
    await ctx.close();
  });

  await step('controls answer the mouse, a press and the keyboard, and picked things look picked', async () => {
    const { ctx, p } = await freshReviewer('look and feel, reviewer');
    assert.equal(await p.isVisible('#nav'), true, 'the menu is there once a folder is open');
    /* A press has to show while the mouse is on the control, so the pressed look must differ from the hover look. */
    for (const sel of ['nav button[data-view=import]', '[data-group=service-provider-tier-2]']) {
      const s = await restHoverPressed(p, sel);
      assert.ok(allDiffer(s), sel + ': rest, hover and pressed each look different: ' + JSON.stringify(s));
    }
    /* The current menu item keeps its fill under the mouse, so its label stays readable, and answers with an inner line. */
    let s = await restHoverPressed(p, 'nav button.on');
    assert.equal(s.hover, s.rest, 'the current menu item keeps its fill under the mouse: ' + JSON.stringify(s));
    await p.locator('nav button.on').hover(); await p.waitForTimeout(260);
    assert.notEqual(await p.locator('nav button.on').evaluate(el => getComputedStyle(el).boxShadow), 'none', 'and shows an inner line there');
    await p.mouse.move(1, 1);
    await p.locator('nav button[data-view=import]').focus(); await p.keyboard.press('Shift+Tab');
    assert.deepEqual(await p.evaluate(() => [!!document.activeElement.closest('.top'), getComputedStyle(document.activeElement).outlineColor]), [true, 'rgb(255, 255, 255)'], 'the keyboard ring is white on the dark top bar');
    await p.click('[data-group=service-provider-tier-1]');
    await p.locator('#editor').waitFor();
    assert.equal(await p.locator('[data-group=service-provider-tier-1]').evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(227, 241, 245)', 'the open group is filled');
    s = await restHoverPressed(p, '#accept');
    assert.ok(allDiffer(s), 'main button: ' + JSON.stringify(s));
    s = await restHoverPressed(p, '#not-required');
    assert.ok(allDiffer(s), 'plain button: ' + JSON.stringify(s));
    /* A box with the keyboard in it has a brand ring, and one in error keeps its red edge. */
    await p.fill('#m-cgl-each-occurrence', 'abc'); await p.press('#m-cgl-each-occurrence', 'Tab');
    await p.keyboard.press('Shift+Tab');
    /* The edge fades to red over a moment, so wait for the colour itself, not for a fixed time. */
    await p.waitForFunction(() => getComputedStyle(document.querySelector('#m-cgl-each-occurrence')).borderTopColor === 'rgb(164, 38, 44)', null, { timeout: 5000 });
    const box = await p.locator('#m-cgl-each-occurrence').evaluate(el => { const c = getComputedStyle(el); return { focused: document.activeElement === el, bad: el.classList.contains('bad'), ring: c.outlineColor, width: c.outlineWidth, edge: c.borderTopColor }; });
    assert.deepEqual(box, { focused: true, bad: true, ring: 'rgb(15, 94, 117)', width: '3px', edge: 'rgb(164, 38, 44)' });
    await p.keyboard.press('Tab');
    s = await restHoverPressed(p, '#m-cgl-each-occurrence', 'borderTopColor');
    assert.deepEqual([s.rest, s.hover], ['rgb(164, 38, 44)', 'rgb(164, 38, 44)'], 'and under the mouse');
    /* Drop-downs carry one arrow of our own, and fall back to the browser's in a Windows contrast theme. */
    assert.equal(await p.locator('select[id^="req-"]').first().evaluate(el => getComputedStyle(el).appearance), 'none');
    await p.emulateMedia({ forcedColors: 'active' });
    assert.equal(await p.locator('select[id^="req-"]').first().evaluate(el => getComputedStyle(el).appearance), 'auto', 'contrast themes get the browser arrow back');
    s = await restHoverPressed(p, 'nav button.on');
    assert.deepEqual([s.hover, s.pressed], [s.rest, s.rest], 'contrast themes: the current menu item keeps its system fill under the mouse and while pressed, so its words stay readable: ' + JSON.stringify(s));
    await p.emulateMedia({ forcedColors: 'none' });
    await ctx.close();

    /* The vendor form: the same press rule, an error edge that survives the mouse, and a white ring on the dark bar. */
    const vctx = await browser.newContext({ viewport: { width: 1100, height: 800 } });
    const f = await vctx.newPage(); watch(f, 'look and feel, vendor form');
    await f.goto(url + 'form.html');
    await f.locator('#step-title').waitFor();
    await f.keyboard.press('Tab');
    assert.deepEqual(await f.evaluate(() => [document.activeElement.className, getComputedStyle(document.activeElement).outlineColor]), ['skip', 'rgb(255, 255, 255)'], 'the skip link has a ring that shows on the dark bar');
    s = await restHoverPressed(f, '#next');
    assert.ok(allDiffer(s), 'Next: ' + JSON.stringify(s));
    await f.click('#next');
    await f.locator('#legalName').waitFor();
    await f.click('#next');
    await f.locator('[role=alert]').first().waitFor();
    s = await restHoverPressed(f, '#legalName', 'borderTopColor');
    assert.deepEqual([s.rest, s.hover], ['rgb(164, 38, 44)', 'rgb(164, 38, 44)'], 'a box in error keeps its red edge under the mouse');
    await vctx.close();
  });


  /* On a phone every screen wraps: nothing runs past the right edge, no box cuts off what is typed in it, and the
     page never scrolls sideways. Served runs also save a picture of each screen to test-results/phone. */
  await step('phone: every reviewer screen and the vendor form wrap at 390 pixels wide', async () => {
    const shots = !FROM_DISK;
    if (shots) mkdirSync('test-results/phone', { recursive: true });
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, acceptDownloads: true });
    const p = await ctx.newPage(); watch(p, 'phone wrap');
    await p.addInitScript(STRAY);
    await p.goto(appUrl + '?demo');
    await p.fill('#company', 'Sample Freight Co');
    await p.fill('#me-name', 'John Doe');
    await p.fill('#me-title', 'Risk Manager');
    await p.click('#create');
    await p.getByRole('heading', { name: 'Insurance requirements' }).waitFor();
    const problems = [];
    const check = async (name) => {
      await p.waitForTimeout(150);
      const found = await p.evaluate(() => {
        const vw = document.documentElement.clientWidth, out = [];
        if (document.documentElement.scrollWidth > vw + 1) out.push('page scrolls sideways (' + document.documentElement.scrollWidth + 'px)');
        const cv = document.createElement('canvas').getContext('2d');
        for (const e of document.querySelectorAll('body *')) {
          const r = e.getBoundingClientRect();
          if (!r.width || !r.height) continue;
          const cs = getComputedStyle(e);
          if (cs.visibility === 'hidden') continue;
          const own = [...e.childNodes].filter(n => n.nodeType === 3 && n.textContent.trim()).map(n => n.textContent.trim()).join(' ').slice(0, 60);
          const tag = e.tagName.toLowerCase();
          if (r.right > vw + 1 && (own || ['input', 'textarea', 'select', 'button'].includes(tag))) out.push(tag + ' past the edge: "' + (own || e.value || e.id) + '"');
          if (tag === 'input' && e.value && !['radio', 'checkbox', 'range', 'file', 'hidden', 'password', 'color'].includes(e.type)) {
            cv.font = cs.font;
            const room = e.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
            if (cv.measureText(e.value).width > room + 1) out.push('input cuts off "' + e.value.slice(0, 60) + '"');
          }
        }
        return [...new Set(out)];
      });
      for (const f of found) problems.push(name + ': ' + f);
      if (shots) await p.screenshot({ path: `test-results/phone/${name}.png`, fullPage: true });
    };
    const go = async view => { await p.evaluate(v => document.querySelector(`nav button[data-view=${v}]`).click(), view); await p.waitForTimeout(250); };
    await check('requirements');
    await p.evaluate(() => document.querySelector('[data-group=motor-carrier]').click());
    await p.locator('#editor').waitFor();
    await check('requirements-motor-carrier');
    await p.evaluate(() => document.querySelector('#open-setup').click());
    await p.locator('#setup').waitFor();
    await check('setup');
    await go('home');
    await p.click('#seed');
    await p.locator('[data-vendor=V-0001]').first().waitFor({ state: 'attached' });
    await check('home');
    for (const v of ['invite', 'import', 'agreements', 'help', 'settings']) { await go(v); await check(v); }
    await go('home');
    await p.evaluate(() => document.querySelector('[data-vendor=V-0001] button').click());
    await p.locator('#start-review').waitFor();
    await check('vendor');
    if (await p.locator('#open-full').isVisible()) { await p.click('#open-full'); await check('vendor-full-file'); }
    await p.click('#start-review');
    await p.locator('#go-decision').waitFor();
    await check('review');
    await p.click('#go-decision');
    await p.waitForTimeout(300);
    await check('decision');
    await ctx.close();

    const fctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const f = await fctx.newPage(); watch(f, 'phone wrap, vendor form');
    await f.goto(url + 'form.html');
    await f.locator('#step-title').waitFor();
    const fcheck = async (name) => {
      const found = await f.evaluate(() => {
        const vw = document.documentElement.clientWidth, out = [];
        if (document.documentElement.scrollWidth > vw + 1) out.push('page scrolls sideways');
        for (const e of document.querySelectorAll('body *')) {
          const r = e.getBoundingClientRect();
          const own = [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim());
          if (r.width && r.right > vw + 1 && own) out.push('text past the edge: "' + e.textContent.trim().slice(0, 50) + '"');
        }
        return [...new Set(out)];
      });
      for (const x of found) problems.push(name + ': ' + x);
      if (shots) await f.screenshot({ path: `test-results/phone/${name}.png`, fullPage: true });
    };
    await fcheck('form-welcome');
    await f.click('#next');
    await f.locator('#legalName').waitFor();
    await fcheck('form-business');
    await fctx.close();
    assert.deepEqual(problems, [], 'every screen wraps on a phone');
  });

  /* A vendor type whose every tier is marked not required asks for no insurance. The invite says so and
     the form drops its Insurance step. Every other step above uses a form that does ask for insurance. */
  let bare = null;
  await step('no insurance asked: the invite says so, and the vendor form can still be signed and locked', async () => {
    const { ctx, p } = await freshReviewer('no insurance, reviewer');
    /* Before the requirements are decided, Invite says nothing about what the form will hold. */
    await p.click('nav button[data-view=invite]');
    await p.locator('#inv-group').waitFor();
    assert.equal((await p.textContent('#inv-asks')).trim(), '', 'no claim about the form while nothing is decided');
    assert.equal(await p.getAttribute('#inv-group', 'aria-describedby'), 'inv-asks', 'the line under the list is tied to the list');
    await p.click('nav button[data-view=requirements]');
    for (const tier of [1, 2, 3]) await markNotRequired(p, tier, tier);
    await p.locator('.banner.ok', { hasText: 'Invites unlocked for service providers' }).waitFor();
    await saveContact(p);
    const made = await invite(p, 'Sample Courier Co');
    assert.deepEqual(made.offered, ['No insurance asked for this vendor type']);
    assert.equal(made.note, 'The vendor form will have no Insurance step.');
    assert.equal(made.asks, 'This form asks for no insurance.', 'the screen that hands over the form says what it asks for');
    assert.ok(made.form.includes('"insurance":null'), 'the form is told to ask for no insurance');
    otherForms.set('/form-no-insurance.html', made.form);
    const sub = await fillBareForm('form-no-insurance.html', made.pass, 'Sample Courier Co');
    assert.equal(sub.name, 'V-0001 Sample Courier Co LLC submission.visub');
    bare = { ctx, p, sub };
  });

  await step('no insurance asked: the vendor form offers no insurance glossary and does not send the vendor to ask about insurance', async () => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const f = await ctx.newPage(); watch(f, 'no insurance, vendor help');
    await f.addInitScript(STRAY);
    await f.goto(url + 'form-no-insurance.html');
    await f.locator('h1', { hasText: 'Welcome, Sample Courier Co' }).waitFor();
    const steps = ['Welcome', 'Your business'];
    for (let i = 0; i < steps.length; i++) {
      if (i) await f.click('#next');
      await f.locator('.lbl', { hasText: ': ' + steps[i] }).waitFor();
      assert.equal(await f.isHidden('#help-btn'), true, steps[i] + ': no button for the insurance glossary');
      await f.click('#step-help');
      await f.locator('#help-title', { hasText: 'Help: ' + steps[i] }).waitFor();
      assert.equal(await f.locator('#help-all').count(), 0, steps[i] + ': no link to insurance terms');
      assert.ok(!/insurance|certificate/i.test(await f.locator('#help').innerText()), steps[i] + ': the step help says nothing about insurance');
      await f.click('#help-close');
    }
    await ctx.close();
  });

  await step('no insurance asked: the locked file imports and nothing about insurance is flagged', async () => {
    const { p, sub } = bare;
    await unlockImport(p, sub);
    assert.equal(await p.locator('#own-checks li[data-check=insurance]').count(), 0, 'no insurance comparison is claimed when none was asked for');
    assert.equal(await p.locator('#tamper-flag').count(), 0);
    await p.click('#save-import');
    await p.locator('h1', { hasText: 'V-0001 Sample Courier Co' }).waitFor();
    await p.locator('.chip', { hasText: 'Submitted' }).first().waitFor();
    await p.locator('#gaps h3', { hasText: "What's missing" }).waitFor();
    assert.deepEqual(await p.locator('#gaps li[data-gap]').evaluateAll(l => l.map(x => x.dataset.gap)), ['emergency-phone'],
      'no missing certificate is reported for a vendor who was never asked for one');
    assert.equal(await p.locator('#coi-card').count(), 0, 'no certificate check is offered');
  });

  await step('"Make a new form" asks which requirements to use when the vendor\'s own are gone, and never picks for the reviewer', async () => {
    const { ctx, p } = bare;
    lastPage = p;
    const invites = () => p.evaluate(async () => {
      const d = await (await window.__demoRoot()).getDirectoryHandle('invites');
      let n = 0; for await (const e of d.entries()) n++;   // eslint-disable-line no-unused-vars
      return n;
    });
    const newForms = () => p.evaluate(async () => {
      const root = await window.__demoRoot();
      const log = await (await (await root.getDirectoryHandle('1 New')).getDirectoryHandle('V-0002 Sample Roofing Co')).getDirectoryHandle('log');
      let n = 0;
      for await (const [, fh] of log.entries()) if (JSON.parse(await (await fh.getFile()).text()).type === 'form-reissued') n++;
      return n;
    });
    const openVendor = async () => {
      await p.click('nav button[data-view=home]');
      await p.locator('[data-vendor=V-0002] button').first().click();
      await p.locator('h1', { hasText: 'V-0002 Sample Roofing Co' }).waitFor();
    };
    const second = await invite(p, 'Sample Roofing Co', null, true);
    assert.equal(second.asks, 'This form asks for no insurance.');
    assert.equal(second.drawn, 1, 'two presses on Create vendor form made one form');
    assert.equal(await invites(), 2, 'and one file');
    /* The company now asks Tier 2 and Tier 3 vendors for insurance. */
    await p.click('nav button[data-view=requirements]');
    for (const [tier, version] of [[2, 4], [3, 5]]) {
      await p.click(`[data-group=service-provider-tier-${tier}]`);
      await p.click('#accept');
      await p.locator('.banner.ok', { hasText: `Saved as version ${version}.` }).waitFor();
    }
    /* A form is never made from a tier that is not in force. Invite refuses; it does not fall back to another tier. */
    await p.click('nav button[data-view=invite]');
    await p.locator('#inv-group').waitFor();
    await p.evaluate(() => { document.querySelector('#inv-group option:checked').value = 'service-provider-tier-1'; });
    await p.fill('#inv-name', 'Sample Painting Co');
    await p.click('#create-form');
    await p.locator('.banner.bad', { hasText: 'Pick the insurance requirements for this form.' }).waitFor({ timeout: 5000 });
    assert.equal(await invites(), 2, 'no form was made');
    await openVendor();
    await p.getByRole('button', { name: 'Make a new form' }).click();
    await p.locator('#reissue-ask').waitFor({ timeout: 5000 });
    await p.locator('#reissue-why', { hasText: "No insurance requirements are on record for this vendor's form. Pick the requirements the new form should use." }).waitFor();
    assert.deepEqual(await p.locator('#reissue-group option').evaluateAll(o => o.map(x => x.value)), ['', 'service-provider-tier-2', 'service-provider-tier-3'],
      'every tier in force is offered and none is picked for the reviewer');
    assert.equal(await p.inputValue('#reissue-group'), '');
    await p.click('#reissue-make');
    await p.locator('.banner.bad', { hasText: 'Pick the insurance requirements for the new form.' }).waitFor();
    assert.equal(await invites(), 2, 'no form is made until the reviewer picks');
    await p.selectOption('#reissue-group', 'service-provider-tier-3');
    await p.locator('#reissue-asks', { hasText: 'The vendor sees a sample certificate built from these.' }).waitFor({ timeout: 5000 });
    assert.equal(await p.locator('#reissue-ask .banner.bad').count(), 0, 'the message goes once a tier is picked');
    /* Two presses before the first has finished make one form, not two. Each form made draws one passphrase, so count those. */
    await p.evaluate(() => {
      window.__drawn = 0;   // the counter put in place when this vendor was invited is still there
      const b = document.querySelector('#reissue-make'); b.click(); b.click();
    });
    await p.locator('h1', { hasText: 'New vendor form for V-0002 Sample Roofing Co' }).waitFor();
    await p.waitForTimeout(300);   // room for a second, unwanted form to finish, so the count below is final
    assert.equal(await p.evaluate(() => window.__drawn), 1, 'two presses made one form');
    assert.equal(await newForms(), 1, 'one new form on record');
    assert.equal((await p.textContent('#form-asks')).trim(), 'This form asks for insurance, using your requirements for Service provider, Tier 3 High hazard.');
    const again = (await downloaded(p, () => p.click('#download-form'))).bytes.toString('utf8');
    assert.ok(again.includes('"groupId":"service-provider-tier-3"'), 'the new form carries the tier the reviewer picked');
    assert.equal(await invites(), 3);
    /* The tier now on record is in force, so one more new form needs no question. */
    await openVendor();
    await p.getByRole('button', { name: 'Make a new form' }).click();
    await p.locator('h1', { hasText: 'New vendor form for V-0002 Sample Roofing Co' }).waitFor();
    assert.equal(await p.locator('#reissue-ask').count(), 0);
    assert.equal((await p.textContent('#form-asks')).trim(), 'This form asks for insurance, using your requirements for Service provider, Tier 3 High hazard.');
    /* Tier 3 is set aside again. The vendor's tier is gone, so the reviewer is asked, even with one tier left. */
    await p.click('nav button[data-view=requirements]');
    await markNotRequired(p, 3, 6);
    await openVendor();
    const before = await invites();
    await p.getByRole('button', { name: 'Make a new form' }).click();
    await p.locator('#reissue-why', { hasText: 'was made for Service provider, Tier 3 High hazard, which is no longer in force. The new form will use the requirements below.' }).waitFor({ timeout: 5000 });
    assert.deepEqual(await p.locator('#reissue-group option').evaluateAll(o => o.map(x => x.value)), ['service-provider-tier-2']);
    assert.equal(await invites(), before, 'still nothing is made until the reviewer says so');
    /* Cancel goes back to the vendor the reviewer was on. */
    await p.getByRole('button', { name: 'Cancel' }).click();
    await p.locator('#reissue-ask').waitFor({ state: 'detached', timeout: 5000 });
    await p.locator('#vendor-actions').waitFor({ timeout: 5000 });
    await p.locator('h1', { hasText: 'V-0002 Sample Roofing Co' }).waitFor();
    assert.equal(await invites(), before);
    await ctx.close();
  });

  await step('a tier saved with every coverage set to Not required asks for no insurance: every reviewer screen agrees, and the vendor can be approved', async () => {
    const { ctx, p } = await freshReviewer('empty tier, reviewer');
    await p.click('[data-group=service-provider-tier-1]');
    assert.equal(await p.locator('#asks-none').count(), 0, 'a tier with coverages required carries no such note');
    const ids = await p.locator('select[id^="req-"]').evaluateAll(s => s.map(x => x.id));
    assert.ok(ids.length >= 3, 'the tier lists its coverages');
    for (const id of ids) await p.selectOption('#' + id, 'not-required');
    await p.locator('#asks-none', { hasText: 'these requirements ask vendors for no insurance' }).waitFor({ timeout: 5000 });
    assert.equal(await p.textContent('#accept'), 'Save edits');
    await p.click('#accept');
    await p.locator('.banner.ok', { hasText: 'Saved as version 1.' }).waitFor();
    await markNotRequired(p, 2, 2);
    await markNotRequired(p, 3, 3);
    await saveContact(p);
    /* Reviewer help offers a sample certificate only for a tier that asks for something. */
    await p.click('nav button[data-view=help]');
    await p.getByRole('button', { name: 'Sample certificate', exact: true }).click();
    await p.locator('.help-main .banner.warn', { hasText: 'No requirements group asks for insurance.' }).waitFor({ timeout: 5000 });
    assert.equal(await p.locator('#sample-group').count(), 0, 'no empty sample to preview or download');
    const made = await invite(p, 'Sample Translator Co');
    assert.deepEqual(made.offered, ['Service provider, Tier 1 Low hazard']);
    assert.equal(made.note, 'These requirements ask for no insurance. The vendor form will have no Insurance step.');
    assert.equal(made.asks, 'This form asks for no insurance.');
    assert.ok(made.form.includes('"insurance":null'));
    otherForms.set('/form-empty-tier.html', made.form);
    const sub = await fillBareForm('form-empty-tier.html', made.pass, 'Sample Translator Co');
    await unlockImport(p, sub);
    assert.equal(await p.locator('#own-checks li[data-check=insurance]').count(), 0, 'no insurance comparison is claimed for a tier that asks for nothing');
    await p.click('#save-import');
    await p.locator('h1', { hasText: 'V-0001 Sample Translator Co' }).waitFor();
    await p.locator('#gaps h3', { hasText: "What's missing" }).waitFor();
    assert.deepEqual(await p.locator('#gaps li[data-gap]').evaluateAll(l => l.map(x => x.dataset.gap)), ['emergency-phone']);
    assert.equal(await p.locator('#coi-card').count(), 0, 'no certificate check is offered for a tier that asks for nothing');
    await p.click('#start-review');
    await p.locator('#review-checklist').waitFor();
    assert.equal(await p.locator('#review-checklist li[data-item=coi-not-checked]').count(), 0, 'the checklist asks for no certificate check');

    /* The company now asks Tier 2 vendors for insurance. A vendor invited under Tier 1 is still asked for nothing:
       no check is needed to approve them. The card is there so the reviewer can check them against Tier 2 if their
       work has changed, and no tier is picked for the reviewer. */
    await p.click('nav button[data-view=requirements]');
    await p.click('[data-group=service-provider-tier-2]');
    await p.click('#accept');
    await p.locator('.banner.ok', { hasText: 'Saved as version 4.' }).waitFor();
    await p.click('nav button[data-view=home]');
    await p.click('[data-tab="2 In Progress"]');
    await p.locator('[data-vendor=V-0001] button').first().click();
    await p.locator('#review-checklist').waitFor();
    await p.locator('#coi-card .chip', { hasText: 'Not needed' }).waitFor({ timeout: 5000 });
    await p.locator('#coi-why', { hasText: "This vendor's tier asks for no insurance, so no certificate check is needed." }).waitFor();
    assert.equal(await p.locator('#review-checklist li[data-item=coi-not-checked]').count(), 0, 'and the checklist still asks for none');
    await p.click('#coi-open');
    assert.deepEqual(await p.locator('#coi-group option').evaluateAll(o => o.map(x => x.value)), ['', 'service-provider-tier-2'], 'the tier that asks for nothing is not offered');
    assert.equal(await p.inputValue('#coi-group'), '', 'no tier is picked for the reviewer');
    await p.click('#go-decision');
    await p.locator('h1', { hasText: 'Decision for V-0001 Sample Translator Co' }).waitFor();
    await p.check('#dec-approve');
    for (const box of await p.$$('#dec-checks input[type=checkbox]')) await box.check();
    await p.click('#save-decision');
    await p.locator('.banner.ok', { hasText: 'V-0001 is approved and moved to 4 Complete.' }).waitFor({ timeout: 10000 });

    /* A second vendor under Tier 1 whose work has changed: the reviewer checks them against Tier 2, and that check counts. */
    const second = await invite(p, 'Sample Painting Co', 'service-provider-tier-1');
    assert.deepEqual(second.offered, ['Service provider, Tier 1 Low hazard', 'Service provider, Tier 2 Medium hazard']);
    assert.equal(second.asks, 'This form asks for no insurance.');
    otherForms.set('/form-empty-tier-2.html', second.form);
    const sub2 = await fillBareForm('form-empty-tier-2.html', second.pass, 'Sample Painting Co');
    await unlockImport(p, sub2);
    await p.click('#save-import');
    await p.locator('h1', { hasText: 'V-0002 Sample Painting Co' }).waitFor();
    await p.click('#start-review');
    await p.locator('#review-checklist').waitFor();
    assert.equal(await p.locator('#review-checklist li[data-item=coi-not-checked]').count(), 0);
    await p.click('#coi-open');
    await p.click('#coi-save');
    await p.locator('#coi-card .banner.bad', { hasText: 'Pick the tier for this vendor first.' }).waitFor({ timeout: 5000 });
    await p.selectOption('#coi-group', 'service-provider-tier-2');
    await p.locator('#coi-insured').waitFor();
    assert.equal(await p.locator('#coi-card .banner.bad').count(), 0, 'the message goes once a tier is picked');
    /* Going back to the empty line is harmless. */
    await p.selectOption('#coi-group', '');
    await p.locator('#coi-card', { hasText: 'Pick the tier first.' }).waitFor({ timeout: 5000 });
    assert.deepEqual(errors, [], 'the page threw nothing on the way back to the empty line');
    await p.selectOption('#coi-group', 'service-provider-tier-2');
    await p.fill('#coi-insured', 'Sample Painting Co LLC');
    await p.click('#coi-save');
    await p.locator('.banner', { hasText: 'COI check saved' }).waitFor();
    await p.locator('#review-checklist li[data-kind=fail]').first().waitFor({ timeout: 5000 });
    /* The card and the checklist agree: this check is counted. */
    await p.locator('#coi-card .chip').first().waitFor();
    assert.equal(await p.locator('#coi-card .chip', { hasText: 'Not needed' }).count(), 0);
    assert.equal(await p.locator('#coi-why').count(), 0, 'a check against a tier that asks is counted, and the card does not say otherwise');
    await p.click('#go-decision');
    await p.check('#dec-approve');
    await p.click('#save-decision');
    await p.locator('#decision .banner.bad', { hasText: 'Pick Approve with exception or Not approved' }).waitFor({ timeout: 5000 });

    /* A vendor invited under Tier 2 is held to Tier 2. */
    const other = await invite(p, 'Sample Roofing Co', 'service-provider-tier-2');
    assert.equal(other.note, 'The vendor sees a sample certificate built from these.');
    assert.equal(other.asks, 'This form asks for insurance, using your requirements for Service provider, Tier 2 Medium hazard.');
    await p.click('nav button[data-view=home]');
    await p.click('[data-tab="1 New"]');
    await p.locator('[data-vendor=V-0003] button').first().click();
    await p.locator('h1', { hasText: 'V-0003 Sample Roofing Co' }).waitFor();
    await p.locator('#coi-card .chip', { hasText: 'Not checked' }).waitFor();
    await p.click('#coi-open');
    assert.deepEqual(await p.locator('#coi-group option').evaluateAll(o => o.map(x => x.value)), ['service-provider-tier-2']);
    await p.locator('#coi-group-from', { hasText: "This is the tier on the vendor's invite." }).waitFor();
    await p.click('nav button[data-view=help]');
    await p.getByRole('button', { name: 'Sample certificate', exact: true }).click();
    assert.deepEqual(await p.locator('#sample-group option').evaluateAll(o => o.map(x => x.value)), ['service-provider-tier-2'], 'only the tier that asks has a sample');

    /* Tier 2 is later set aside while Tier 3 asks. The check made against Tier 2 is still shown, and no longer counted. */
    await p.click('nav button[data-view=requirements]');
    await p.click('[data-group=service-provider-tier-3]');
    await p.click('#accept');
    await p.locator('.banner.ok', { hasText: 'Saved as version 5.' }).waitFor();
    await markNotRequired(p, 2, 6);
    await p.click('nav button[data-view=home]');
    await p.click('[data-tab="2 In Progress"]');
    await p.locator('[data-vendor=V-0002] button').first().click();
    await p.locator('#review-checklist').waitFor();
    await p.locator('#coi-why', { hasText: "This check is not counted at review: this vendor's tier asks for no insurance." }).waitFor({ timeout: 5000 });
    assert.equal(await p.locator('#review-checklist li[data-item^="coi"]').count(), 0, 'nothing from that check is on the checklist');
    await ctx.close();
  });

  if (!FROM_DISK) {
  await step('opened from a file on disk: Try the demo runs in this tab and says so', async () => {
    /* A page opened from disk gets no private browser storage, so the demo keeps its records in memory.
       Every other step here loads the app from 127.0.0.1, which never shows this. */
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, acceptDownloads: true });
    const p = await ctx.newPage(); lastPage = p;
    await p.addInitScript(STRAY);
    p.on('pageerror', e => errors.push('from disk: ' + e.message));
    p.on('console', m => { if (m.type() === 'error') errors.push('from disk: ' + m.text()); });
    p.on('request', r => { if (!/^(file|blob):/.test(r.url())) errors.push('from disk: unexpected network request: ' + r.url()); });
    await p.goto(diskUrl);
    await p.locator('#demo-note', { hasText: 'in this tab only' }).waitFor();
    await p.getByRole('button', { name: 'Try the demo' }).click();
    await p.getByRole('heading', { name: 'Set up this records folder' }).waitFor({ timeout: 5000 });
    await p.locator('#folder', { hasText: 'this tab only' }).waitFor();
    await p.locator('#memory-demo', { hasText: 'Closing or reloading this tab clears it' }).waitFor();
    await p.fill('#company', 'Sample Facilities Co');
    await p.fill('#me-name', 'John Doe');
    await p.fill('#me-title', 'Risk Manager');
    await p.getByRole('button', { name: 'Create records folder' }).click();
    await p.getByRole('heading', { name: 'Insurance requirements' }).waitFor();
    /* The records are real enough to work with: sample vendors, a review that moves a folder, the register. */
    await p.click('nav button[data-view=home]');
    await p.locator('.card', { has: p.locator('#seed'), hasText: 'until you close or reload this tab' }).waitFor();
    await p.click('#seed');
    await p.locator('[data-vendor=V-0001]').waitFor();
    assert.equal((await p.textContent('[data-tab="1 New"] .count')).trim(), '3');
    await p.locator('[data-vendor=V-0001] button').first().click();
    await p.click('#start-review');
    await p.locator('.banner.ok', { hasText: 'moved to 2 In Progress' }).waitFor();
    await p.click('text=Back to vendors');
    assert.equal((await p.textContent('[data-tab="2 In Progress"] .count')).trim(), '3');
    const reg = await downloaded(p, () => p.click('#register'));
    assert.equal(reg.bytes.subarray(0, 2).toString(), 'PK');
    /* Leaving the page would wipe this demo, so the browser asks first. */
    const asked = p.waitForEvent('dialog');
    p.reload().catch(() => {});
    const leave = await asked;
    assert.equal(leave.type(), 'beforeunload');
    await leave.accept();
    await p.getByRole('heading', { name: 'Open your records folder' }).waitFor();
    await ctx.close();
  });

  const fresh = async (label, init, viewport = { width: 1280, height: 800 }) => {
    const ctx = await browser.newContext({ viewport });
    if (init) await ctx.addInitScript(init);
    const p = await ctx.newPage(); lastPage = p;
    await p.addInitScript(STRAY);
    p.on('pageerror', e => errors.push(label + ': ' + e.message));
    p.on('console', m => { if (m.type() === 'error') errors.push(label + ': ' + m.text()); });
    return { ctx, p };
  };

  await step('from disk with site data blocked: the demo still opens and keeps your name for the tab', async () => {
    /* Chrome's "don't allow sites to save data" setting, or a managed-browser policy, refuses localStorage as well. */
    const { ctx, p } = await fresh('site data blocked', () => {
      Object.defineProperty(window, 'localStorage', { configurable: true, get() { throw new DOMException('Access is denied for this document.', 'SecurityError'); } });
    });
    await p.goto(diskUrl);
    await p.getByRole('button', { name: 'Try the demo' }).click();
    await p.getByRole('heading', { name: 'Set up this records folder' }).waitFor({ timeout: 5000 });
    await p.fill('#company', 'Sample Facilities Co');
    await p.fill('#me-name', 'John Doe');
    await p.fill('#me-title', 'Risk Manager');
    await p.getByRole('button', { name: 'Create records folder' }).click();
    await p.getByRole('heading', { name: 'Insurance requirements' }).waitFor();
    await p.click('nav button[data-view=settings]');
    assert.equal(await p.inputValue('#s-me-name'), 'John Doe');
    await p.locator('#app', { hasText: 'your name is kept only until you close or reload this tab' }).waitFor();
    assert.ok(!(await p.textContent('#app')).includes('Saved in this browser only'), 'no promise that the name is saved');
    const served = await ctx.newPage();
    await served.goto(url);
    await served.locator('#demo-note', { hasText: 'in this tab only' }).waitFor();
    await ctx.close();
  });

  await step('a name change sticks even when one earlier save to the browser failed', async () => {
    const { ctx, p } = await fresh('save fails once', () => {
      const set = Storage.prototype.setItem; let failed = false;
      Storage.prototype.setItem = function (k, v) {
        if (k === 'vi.me' && !failed) { failed = true; throw new DOMException('The quota has been exceeded.', 'QuotaExceededError'); }
        return set.call(this, k, v);
      };
    });
    await p.goto(url + '?demo');
    await p.fill('#company', 'Sample Facilities Co');
    await p.fill('#me-name', 'John Doe');
    await p.fill('#me-title', 'Risk Manager');
    await p.getByRole('button', { name: 'Create records folder' }).click();
    await p.getByRole('heading', { name: 'Insurance requirements' }).waitFor();
    await p.click('nav button[data-view=settings]');
    await p.fill('#s-me-name', 'Jane Roe');
    await p.click('#save-settings');
    await p.locator('.banner.ok', { hasText: 'Settings saved' }).waitFor();
    await p.click('nav button[data-view=home]');
    await p.click('nav button[data-view=settings]');
    assert.equal(await p.inputValue('#s-me-name'), 'Jane Roe');
    await ctx.close();
  });

  await step('private storage failing for another reason is reported, and no empty demo opens over saved records', async () => {
    const { ctx, p } = await fresh('storage quota', () => {
      navigator.storage.getDirectory = () => Promise.reject(new DOMException('The quota has been exceeded.', 'QuotaExceededError'));
    });
    await p.goto(url);
    await p.getByRole('button', { name: 'Try the demo' }).click();
    await p.locator('.banner.bad', { hasText: 'Could not start the demo: this browser could not open its storage for this page, so nothing was changed.' }).waitFor({ timeout: 5000 });
    await p.locator('.banner.bad', { hasText: '(Browser message: The quota has been exceeded.)' }).waitFor();
    await p.getByRole('heading', { name: 'Open your records folder' }).waitFor();
    assert.equal((await p.textContent('#folder')).trim(), '', 'the header does not say a demo is open');
    await ctx.close();
  });

  await step('a served page that is refused private storage runs the demo in the tab without saying it was opened from a file', async () => {
    const { ctx, p } = await fresh('storage refused', () => {
      navigator.storage.getDirectory = () => Promise.reject(new DOMException('Storage is not allowed here.', 'SecurityError'));
    });
    await p.goto(url);
    await p.getByRole('button', { name: 'Try the demo' }).click();
    await p.getByRole('heading', { name: 'Set up this records folder' }).waitFor({ timeout: 5000 });
    const banner = (await p.textContent('#memory-demo')).trim();
    assert.match(banner, /this demo lives in this tab only\. Closing or reloading this tab clears it\.$/);
    assert.ok(!/from a file/.test(banner), banner);
    assert.equal((await p.textContent('#folder')).trim(), 'Demo records (this tab only)');
    await ctx.close();
  });

  await step('over plain http from another machine the page says what it needs instead of starting a demo that cannot work', async () => {
    /* Away from 127.0.0.1, plain http is not a secure page: the browser switches off the hashing and storage the app runs on. */
    const other = await launch({ args: ['--host-resolver-rules=MAP intranet.test 127.0.0.1'] });
    try {
      const p = await other.newPage(); lastPage = p;
      p.on('pageerror', e => errors.push('plain http: ' + e.message));
      await p.goto(`http://intranet.test:${server.address().port}/`);
      assert.equal(await p.evaluate(() => window.isSecureContext), false);
      for (const address of ['', '?demo']) {
        await p.goto(`http://intranet.test:${server.address().port}/` + address);
        await p.getByRole('heading', { name: 'Open your records folder' }).waitFor();
        await p.locator('#insecure', { hasText: 'Open the downloaded file from your computer, or serve it over https.' }).waitFor({ timeout: 5000 });
        assert.equal(await p.isDisabled('#demo'), true);
        assert.equal(await p.isDisabled('#pick'), true);
        assert.ok(!/try the demo\./i.test(await p.textContent('#app')), 'nothing on the page still recommends the demo');
        assert.equal(await p.locator('#demo-note').count(), 0);
      }
    } finally { await other.close(); }
  });
  }

  assert.deepEqual(errors, [], 'no page errors or network requests');
  console.log(`\n${passed} browser checks passed (${FROM_DISK ? 'app opened from disk' : 'app served from 127.0.0.1'})`);
} catch (e) {
  console.error('FAIL', e.message, errors.length ? '\nPage errors: ' + errors.join('\n') : '');
  for (const pg of [lastPage]) if (pg && !pg.isClosed()) console.error('Page text at failure:\n' + (await pg.evaluate(() => document.body.innerText).catch(() => '(unreadable)')).slice(0, 3000));
  process.exitCode = 1;
} finally {
  await browser.close();
  server.close();
}
