import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const V = require('../../src/js/vendor.js');

const sub = () => {
  const s = JSON.parse(readFileSync(new URL('../../samples/submission.sample.json', import.meta.url), 'utf8'));
  s.contacts.emergency.phone = '(555) 010-0199';   // the shipped sample reuses one number; a clean vendor has its own 24-hour line
  return s;
};
const agreements = [{ id: 'site-safety-rules', name: 'Site safety rules', version: 1, sha256: '0'.repeat(64) }];
const summary = (over) => Object.assign({ status: 'submitted', invitedAt: '2026-12-01T00:00:00Z', lastInviteAt: '2026-12-01T00:00:00Z',
  bank: { flagged: false, callbacks: [], approved: null }, acknowledged: agreements.map(a => ({ id: a.id, version: a.version, sha256: a.sha256 })) }, over);
const ids = (g) => g.map(x => x.id);

test('a clean submission has no gaps', () => {
  assert.deepEqual(V.findGaps({ summary: summary(), submission: sub(), agreements }), []);
});

test('no submission yet, and an old form says how old', () => {
  const s = summary({ status: 'invited' });
  assert.deepEqual(V.findGaps({ summary: s, submission: null, agreements, now: new Date('2026-12-05T00:00:00Z') }).map(g => g.text), ['No submission yet.']);
  assert.match(V.findGaps({ summary: s, submission: null, agreements, now: new Date('2027-01-15T00:00:00Z') })[0].text, /The form is 45 days old/);
});

test('bank change: callback first, then a second person', () => {
  assert.deepEqual(ids(V.findGaps({ summary: summary({ bank: { flagged: true, callbacks: [], approved: null } }), submission: sub(), agreements })), ['bank-callback']);
  assert.deepEqual(ids(V.findGaps({ summary: summary({ bank: { flagged: true, callbacks: [{}], approved: null } }), submission: sub(), agreements })), ['bank-approval']);
  assert.deepEqual(ids(V.findGaps({ summary: summary({ bank: { flagged: true, callbacks: [{}], approved: { at: 'x' } } }), submission: sub(), agreements })), []);
});

test('agreements: a new one not agreed and an old version both show', () => {
  const now = [{ id: 'site-safety-rules', name: 'Site safety rules', version: 2, sha256: 'b' }, { id: 'terms', name: 'Terms', version: 1, sha256: 't' }];
  const g = V.findGaps({ summary: summary(), submission: sub(), agreements: now }).map(x => x.text);
  assert.ok(g.includes('Has not agreed to Terms.'));
  assert.ok(g.includes('Agreed to an older version of Site safety rules (v1, now v2).'));
});

test('W-9 name, missing tax form, paper signature, remit address and emergency phone', () => {
  const s = sub();
  s.tax.nameOnReturn = 'Other Name Inc';
  s.documents = [];
  s.signature.paper = true;
  s.business.remitSame = false; s.business.remitAddress = 'PO Box 9, Elsewhere, TX 70000';
  s.contacts.emergency.phone = s.contacts.primary.phone;
  const g = V.findGaps({ summary: summary(), submission: s, agreements });
  assert.deepEqual(ids(g), ['w9-name', 'tax-form', 'paper-signature', 'remit-address', 'emergency-phone']);
  assert.equal(g[0].text, 'W-9 name "Other Name Inc" does not match the legal name "Sample HVAC Co LLC".');
  assert.equal(g[2].text, 'Signed on paper, but no signed page is attached.');
});

test('small spelling differences in the W-9 name are not a gap; foreign vendors are flagged to check', () => {
  const s = sub(); s.tax.nameOnReturn = 'sample hvac co, llc';
  assert.deepEqual(V.findGaps({ summary: summary(), submission: s, agreements }), []);
  const f = sub(); f.tax.foreign = true; f.documents = [{ role: 'w8', file: 'documents/w8.pdf' }];
  assert.deepEqual(ids(V.findGaps({ summary: summary(), submission: f, agreements })), ['foreign']);
});

test('a submitted vendor whose file can not be read still gets the bank and agreement checks', () => {
  assert.deepEqual(ids(V.findGaps({ summary: summary({ bank: { flagged: true, callbacks: [], approved: null } }), submission: null, agreements })), ['bank-callback']);
});

test('insurance: a missing COI and the vendor\'s note both show, and the reviewer decides', () => {
  const s = sub();
  s.insurance = { groupId: 'service-provider-tier-2', asked: ['cgl', 'wc-el'],
    notes: [{ line: 'wc-el', label: "Workers' compensation and employer's liability", reason: 'not-required', explain: 'Sole owner, no employees.' }] };
  s.documents = s.documents.concat({ role: 'proof-wc-el', file: 'documents/proof-wc-el.pdf', originalName: 'exemption.pdf', size: 10, sha256: '0'.repeat(64) });
  const g = V.findGaps({ summary: summary(), submission: s, agreements });
  assert.deepEqual(ids(g), ['coi-missing', 'insurance-note']);
  assert.equal(g[1].text, "Workers' compensation and employer's liability: different from what you asked for. Vendor says not required for their business: \"Sole owner, no employees.\". Proof attached. Your call.");
  s.documents.push({ role: 'coi', file: 'documents/coi.pdf', originalName: 'coi.pdf', size: 10, sha256: '0'.repeat(64) });
  s.insurance.notes = [];
  assert.deepEqual(V.findGaps({ summary: summary(), submission: s, agreements }), []);
});

test('a form that asked for no insurance has no insurance gaps', () => {
  const s = sub(); s.insurance = null;
  assert.deepEqual(V.findGaps({ summary: summary(), submission: s, agreements }), []);
});

test('insurance step: COI is needed, and an open note needs a reason and a few words', () => {
  const spec = { rows: [{ id: 'cgl', label: 'General liability', limits: ['$1M each occ.'] }], ifApplicable: [{ id: 'auto', label: 'Auto liability', limits: [], when: 'you drive for this work' }] };
  assert.deepEqual(V.insuranceLines(spec).map(l => [l.id, l.when]), [['cgl', null], ['auto', 'you drive for this work']]);
  const ctx = { insurance: spec, files: {} };
  assert.deepEqual(V.checkStep('insurance', { insurance: { notes: {} } }, ctx).map(e => e.field), ['coi-file']);
  const form = { insurance: { notes: { cgl: { open: true } } } };
  assert.deepEqual(V.checkStep('insurance', form, { insurance: spec, files: { coi: {} } }).map(e => e.field), ['note-cgl-reason', 'note-cgl-explain']);
  form.insurance.notes.cgl = { open: true, reason: 'exempt', explain: 'State exemption on file.' };
  assert.deepEqual(V.checkStep('insurance', form, { insurance: spec, files: { coi: {} } }), []);
  assert.deepEqual(V.stepsFor({ insurance: spec }).slice(4, 7), ['payment', 'insurance', 'agreements']);
  assert.ok(!V.stepsFor({ insurance: null }).includes('insurance'));
});
