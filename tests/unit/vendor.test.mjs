import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const V = require('../../src/js/vendor.js');

const who = { name: 'Jane Doe', title: 'Office Manager' };
const invited = { type: 'invited', at: '2026-12-01T10:00:00.000Z', vendorId: 'V-0007', vendorName: 'Sample Landscaping', vendorType: 'service-provider', by: who, formId: 'V-0007-aa', passphrase: 'ABCD-EFGH-JKLM' };

test('every status maps to one of the four folders', () => {
  assert.equal(V.folderFor('invited'), '1 New');
  assert.equal(V.folderFor('submitted'), '1 New');
  assert.equal(V.folderFor('in-review'), '2 In Progress');
  assert.equal(V.folderFor('needs-info'), '2 In Progress');
  assert.equal(V.folderFor('not-approved'), '3 Failed');
  assert.equal(V.folderFor('approved-exception'), '4 Complete');
  assert.throws(() => V.folderFor('lost'));
});

test('ids count up from the highest V-number in any folder', () => {
  assert.equal(V.nextId([]), 'V-0001');
  assert.equal(V.nextId(['V-0002 Sample HVAC Co', 'V-0010 Bluegate Freight LLC', 'notes.txt', 'V-0009 x vendor form.html']), 'V-0011');
  assert.equal(V.parseId('V-12345 Big'), 12345);
});

test('names are safe for every sync tool', () => {
  assert.equal(V.safeName('Acme: "Best" <HVAC>/Plumbing?'), 'Acme Best HVAC Plumbing');
  assert.equal(V.safeName('...hidden.'), 'hidden');
  assert.equal(V.safeName(''), 'Unnamed');
  assert.equal(V.vendorFolderName('V-0001', 'Sample HVAC Co.'), 'V-0001 Sample HVAC Co');
});

test('vendor.json is rebuilt from the log, in time order', () => {
  const later = { type: 'submission-imported', at: '2026-12-05T09:00:00.000Z', vendorId: 'V-0007', by: who, file: 'f', checkCode: 'aaaa', filesMatched: 4,
    summary: { legalName: 'Sample Landscaping LLC', bankName: 'Sample Bank', bankLast4: '4417', agreements: [{ id: 'terms', version: 1, sha256: 'x' }] } };
  const review = { type: 'review-started', at: '2026-12-06T09:00:00.000Z', vendorId: 'V-0007', by: who };
  const s = V.summarize([review, later, invited]);
  assert.equal(s.status, 'in-review');
  assert.equal(s.submissions.length, 1);
  assert.equal(s.latest.legalName, 'Sample Landscaping LLC');
  assert.equal(s.acknowledged[0].id, 'terms');
  assert.deepEqual(s.history.map(h => h.type), ['invited', 'submission-imported', 'review-started']);
  assert.throws(() => V.summarize([review]), /start with the invite/);
});

test('a re-submission for an approved vendor keeps its status', () => {
  const s = V.summarize([invited, { type: 'submission-imported', at: '2026-12-09T00:00:00Z', vendorId: 'V-0007', keepStatus: true, summary: {} }]);
  assert.equal(s.status, 'invited');
});

test('invite aging: a chip at 30 days in 1 New, reset by a new form (fix 5)', () => {
  const s = V.summarize([invited]);
  assert.deepEqual(V.inviteAge(s, '2026-12-30T10:00:00Z'), { days: 29, stale: false });
  assert.deepEqual(V.inviteAge(s, '2026-12-31T10:00:00Z'), { days: 30, stale: true });
  const re = V.summarize([invited, { type: 'form-reissued', at: '2026-12-31T11:00:00Z', vendorId: 'V-0007', by: who }]);
  assert.equal(V.inviteAge(re, '2027-01-02T10:00:00Z').stale, false);
  const sub = V.summarize([invited, { type: 'submission-imported', at: '2026-12-02T00:00:00Z', vendorId: 'V-0007', summary: {} }]);
  assert.equal(V.inviteAge(sub, '2027-02-01T00:00:00Z').stale, false, 'only vendors still waiting on the form age');
});

test('tax id format checks', () => {
  assert.deepEqual(V.checkTin('ein', '12-3456789'), { ok: true, last4: '6789' });
  assert.equal(V.checkTin('ein', '07-3456789').warning.includes('unusual'), true);
  assert.equal(V.checkTin('ssn', '123-45-6789').ok, true);
  assert.equal(V.checkTin('ssn', '000-12-3456').ok, false);
  assert.equal(V.checkTin('ssn', '666-12-3456').ok, false);
  assert.equal(V.checkTin('ssn', '912-12-3456').ok, false);
  assert.equal(V.checkTin('ssn', '123-00-4567').ok, false);
  assert.equal(V.checkTin('ein', '11-1111111').ok, false);
  assert.equal(V.checkTin('ein', '1234').ok, false);
  assert.equal(V.checkTin('', '123456789').ok, false);
});

test('contacts: safety and emergency only for on-site work and carriers', () => {
  const ids = t => V.contactRoles(t).map(r => r.id);
  assert.deepEqual(ids('service-provider'), ['primary', 'ar', 'safety', 'emergency', 'banking']);
  assert.deepEqual(ids('motor-carrier'), ['primary', 'ar', 'safety', 'emergency', 'banking']);
  assert.deepEqual(ids('broker-forwarder'), ['primary', 'ar', 'banking']);
});

test('vendor form step checks name the field that needs fixing', () => {
  const f = { business: {}, contacts: {}, tax: { tinType: 'ein' }, payment: {}, agreements: {}, sign: {} };
  const fields = (step, ctx) => V.checkStep(step, f, ctx).map(e => e.field);
  assert.deepEqual(fields('business'), ['legalName', 'entityType', 'physicalAddress', 'remitAddress']);
  f.business = { legalName: 'Sample HVAC Co', entityType: 'llc', physicalAddress: '1 Sample St', remitSame: true, stateOfFormation: 'California' };
  assert.deepEqual(fields('business'), ['stateOfFormation']);
  assert.ok(fields('contacts', { vendorType: 'broker-forwarder' }).includes('c-primary-email'));
  assert.deepEqual(fields('tax', { tin: '', files: {} }), ['nameOnReturn', 'classification', 'tin', 'w9-file']);
  f.tax = { tinType: 'ein', nameOnReturn: 'Sample HVAC Co', classification: 'llc' };
  assert.deepEqual(fields('tax', { tin: '12-3456789', files: { w9: {} } }), []);
  f.tax.foreign = true;
  assert.deepEqual(fields('tax', { files: {} }), ['w8-file']);
  f.payment = { method: 'ach', bankName: 'Sample Bank', last4: '123456' };
  assert.deepEqual(fields('payment'), ['last4']);
  f.payment.method = 'check';
  assert.deepEqual(fields('payment'), []);
  assert.deepEqual(fields('agreements', { agreements: [{ id: 'terms', name: 'Terms' }] }), ['ag-terms']);
  f.sign = { name: 'Sam', title: 'Owner' };
  assert.deepEqual(fields('sign', { files: {} }), ['consent', 'intent']);
  f.sign.paper = true;
  assert.deepEqual(fields('sign', { files: {} }), ['signed-file']);
});

const main = { name: 'Jane Doe', phone: '(555) 010-0110', email: 'jane@sample.example' };
const contactFields = (contacts, type) => V.checkStep('contacts', { contacts }, { vendorType: type || 'service-provider' }).map(e => e.field);

test('contacts: Same as Main contact passes and needs no name or phone of its own', () => {
  const c = { primary: main, ar: { sameAs: 'primary' }, safety: { sameAs: 'primary' }, emergency: { sameAs: 'primary' }, banking: { sameAs: 'primary' } };
  assert.deepEqual(contactFields(c), []);
  assert.deepEqual(contactFields({ primary: main, ar: { sameAs: 'primary' }, banking: { sameAs: 'primary' } }, 'broker-forwarder'), []);
  const out = V.resolveContacts(c, 'service-provider');
  assert.deepEqual(out.banking, { name: 'Jane Doe', phone: '(555) 010-0110', email: 'jane@sample.example', sameAs: 'primary' });
  assert.equal(V.submissionSummary({ contacts: out }).bankingPhone, '(555) 010-0110', 'reviewer code sees the real phone');
});

test('contacts: Same as an unfinished Main contact points at the choice, not hidden fields', () => {
  const f = contactFields({ primary: { name: 'Jane' }, ar: { sameAs: 'primary' }, banking: { name: 'Bo', phone: '5550100111' } }, 'broker-forwarder');
  assert.deepEqual(f, ['c-primary-phone', 'c-primary-email', 'c-ar-who']);
});

test('contacts: a Same as chain resolves to the person at the end', () => {
  const c = { primary: main, ar: { name: 'Al Ray', phone: '5550100112' }, safety: { sameAs: 'ar' }, emergency: { sameAs: 'safety' }, banking: { sameAs: 'emergency' } };
  assert.deepEqual(contactFields(c), []);
  const out = V.resolveContacts(c, 'service-provider');
  assert.equal(out.banking.name, 'Al Ray');
  assert.equal(out.banking.sameAs, 'emergency');
  assert.equal(V.resolveContact('banking', c, V.contactRoles('service-provider')).id, 'ar');
});

test('contacts: a Same as loop fails cleanly with one message per role', () => {
  const c = { primary: main, ar: { sameAs: 'banking' }, banking: { sameAs: 'ar' } };
  assert.deepEqual(V.resolveContact('ar', c, V.contactRoles('broker-forwarder')), { problem: 'loop' });
  assert.deepEqual(contactFields(c, 'broker-forwarder'), ['c-ar-who', 'c-banking-who']);
});

test('contacts: Not applicable needs a reason and is only for safety and emergency', () => {
  const ok = { primary: main, ar: { sameAs: 'primary' }, banking: { sameAs: 'primary' } };
  assert.deepEqual(contactFields(Object.assign({}, ok, { safety: { na: true }, emergency: { sameAs: 'primary' } })), ['c-safety-na-reason']);
  assert.deepEqual(contactFields(Object.assign({}, ok, { safety: { na: true, naReason: '  ' }, emergency: { sameAs: 'primary' } })), ['c-safety-na-reason']);
  const withReason = Object.assign({}, ok, { safety: { na: true, naReason: 'We do no work on site.', name: 'old' }, emergency: { sameAs: 'primary' } });
  assert.deepEqual(contactFields(withReason), []);
  assert.deepEqual(V.resolveContacts(withReason, 'service-provider').safety, { na: true, naReason: 'We do no work on site.' }, 'no leftover name');
  assert.deepEqual(contactFields({ primary: main, ar: { na: true, naReason: 'x' }, banking: { na: true, naReason: 'x' } }, 'broker-forwarder'), ['c-ar-who', 'c-banking-who']);
  assert.deepEqual(contactFields({ primary: Object.assign({ na: true, naReason: 'x' }, main), ar: { sameAs: 'primary' }, banking: { sameAs: 'primary' } }, 'broker-forwarder'), ['c-primary-name', 'c-ar-who', 'c-banking-who']);
  assert.deepEqual(contactFields(Object.assign({}, ok, { safety: { na: true, naReason: 'none' }, emergency: { sameAs: 'safety' } })), ['c-emergency-who'], 'Same as a role that does not apply');
});

test('skip for now: only the five answer steps can be skipped', () => {
  assert.deepEqual(V.STEPS.filter(V.canSkip), ['business', 'contacts', 'tax', 'payment', 'agreements']);
  for (const s of ['welcome', 'sign', 'download']) assert.equal(V.canSkip(s), false, s);
});

test('unfinished steps are checked fresh, not read from skip notes', () => {
  const done = {
    business: { legalName: 'Sample HVAC Co', entityType: 'llc', physicalAddress: '1 Sample St', remitSame: true },
    contacts: { primary: main, ar: { sameAs: 'primary' }, banking: { sameAs: 'primary' } },
    tax: { tinType: 'ein', nameOnReturn: 'Sample HVAC Co', classification: 'llc' }, payment: { method: 'check' },
    agreements: { terms: true }, sign: { name: 'Jane Doe', title: 'Owner', consent: true, intent: true }, skipped: { tax: { reason: 'old note', at: 'x' } }
  };
  const ctx = { vendorType: 'broker-forwarder', tin: '12-3456789', files: { w9: {} }, agreements: [{ id: 'terms', name: 'Terms' }] };
  assert.deepEqual(V.unfinishedSteps(done, ctx), [], 'a stale skip note does not block a finished step');
  assert.deepEqual(V.unfinishedSteps(Object.assign({}, done, { skipped: {} }), Object.assign({}, ctx, { tin: '' })), ['tax'], 'the tax id is not saved, so Tax is unfinished after a reload');
  const blankForm = { business: {}, contacts: {}, tax: { tinType: 'ein' }, payment: {}, agreements: {}, sign: {} };
  assert.deepEqual(V.unfinishedSteps(blankForm, ctx), ['business', 'contacts', 'tax', 'payment', 'agreements', 'sign']);
});

const base = {
  business: { legalName: 'Sample HVAC Co', physicalAddress: '1 Sample St', remitSame: true },
  contacts: { primary: { name: 'Sam', phone: '5550100110', email: 'sam@sample.example' } },
  tax: { tinType: 'ein', tinLast4: '6789' }, payment: { method: 'ach', bankName: 'Sample Bank', last4: '4417' },
  agreements: [{ id: 'terms', version: 1, sha256: 'a' }]
};
const clone = x => JSON.parse(JSON.stringify(x));

test('re-submissions show what changed', () => {
  assert.ok(V.diffSubmissions(null, base).every(d => d.change === 'new'));
  const next = clone(base); next.contacts.primary.phone = '5550100199';
  const d = Object.fromEntries(V.diffSubmissions(base, next).map(x => [x.section, x.change]));
  assert.equal(d.Contacts, 'changed');
  assert.equal(d.Business, 'same');
  assert.equal(d.Payment, 'same');
});

test('bank change flags: new last 4, new bank, or new remit-to address', () => {
  assert.equal(V.bankChanged(null, base), false, 'the first submission is not a change');
  assert.equal(V.bankChanged(base, clone(base)), false);
  const a = clone(base); a.payment.last4 = '9032'; assert.equal(V.bankChanged(base, a), true);
  const b = clone(base); b.payment.bankName = ' sample bank '; assert.equal(V.bankChanged(base, b), false, 'spacing and case are not a change');
  const c = clone(base); c.business.remitSame = false; c.business.remitAddress = 'PO Box 9'; assert.equal(V.bankChanged(base, c), true);
});

test('bank change: callback on a number from file, then a second person approves (fix 7)', () => {
  assert.deepEqual(V.checkCallback({ by: who, number: '(555) 010-0111', numberSource: 'on-file', outcome: 'Owner confirmed' }), []);
  assert.ok(V.checkCallback({ by: who, number: '(555) 010-0111', numberSource: 'unknown', outcome: 'ok' })[0].includes('on file'));
  const bank = { flagged: true, approved: null, callbacks: [{ by: who, number: '5550100111' }] };
  assert.equal(V.canApproveBankChange(bank, { name: ' jane doe ' }).ok, false, 'the caller can not approve');
  assert.equal(V.canApproveBankChange(bank, { name: 'Bob Smith' }).ok, true);
  assert.equal(V.canApproveBankChange({ flagged: true, approved: null, callbacks: [] }, { name: 'Bob Smith' }).reason, 'Log the callback first.');
  assert.equal(V.canApproveBankChange({ flagged: false }, { name: 'Sam' }).ok, false);
});

test('agreements changed since the vendor agreed are flagged (fix 6)', () => {
  const current = [{ id: 'terms', name: 'Terms', version: 2, sha256: 'b' }, { id: 'site', name: 'Site rules', version: 1, sha256: 's' }];
  assert.deepEqual(V.agreementsToReack([{ id: 'terms', version: 1, sha256: 'a' }, { id: 'site', version: 1, sha256: 's' }], current),
    [{ id: 'terms', name: 'Terms', agreed: 1, current: 2 }]);
  assert.deepEqual(V.agreementsToReack([], current), [], 'nothing agreed, nothing to re-acknowledge');
});

test('locks end after 30 idle minutes; your own lock is yours', () => {
  const lock = { name: 'Jane Doe', device: 'd1', at: '2026-12-15T10:00:00Z' };
  assert.equal(V.lockState(lock, { name: 'Bob Smith', device: 'd2' }, '2026-12-15T10:29:00Z').held, true);
  assert.equal(V.lockState(lock, { name: 'Bob Smith', device: 'd2' }, '2026-12-15T10:30:00Z').held, false);
  assert.equal(V.lockState(lock, { name: 'jane doe', device: 'd1' }, '2026-12-15T10:05:00Z').mine, true);
  assert.equal(V.lockState(lock, { name: 'Jane Doe', device: 'd9' }, '2026-12-15T10:05:00Z').held, true, 'same name on another computer still waits');
  assert.equal(V.lockState(null, { name: 'x' }).held, false);
});

test('sync conflict copies are recognized', () => {
  for (const n of ['vendor (conflicted copy 2026-12-10).json', 'vendor-DESKTOP-1AB2C3D.json', 'V-0009 Sample (1)', 'review (Case Conflict).json'])
    assert.equal(V.isConflictCopy(n), true, n);
  for (const n of ['V-0009 Sample HVAC Co', '2026-12-15T10-00-00Z invited Jane Doe.json', 'V-0010 Plumbing (CA)'])
    assert.equal(V.isConflictCopy(n), false, n);
});

test('register rows carry last 4 only and no coverage or renewal columns', () => {
  const s = V.summarize([invited, { type: 'submission-imported', at: '2026-12-05T00:00:00Z', vendorId: 'V-0007',
    summary: { legalName: 'Sample Landscaping LLC', tinType: 'ein', tinLast4: '6789', bankName: 'Sample Bank', bankLast4: '4417', paymentMethod: 'ach', agreements: [] } }]);
  const [row] = V.registerRows([s], []);
  assert.equal(row.length, V.REGISTER_HEAD.length);
  assert.equal(row[V.REGISTER_HEAD.indexOf('TIN last 4')], '6789');
  assert.equal(row[V.REGISTER_HEAD.indexOf('Folder')], '1 New');
  assert.ok(!V.REGISTER_HEAD.some(h => /renew|expir|coverage|policy/i.test(h)));
});

test('COI named insured vs W-9: spelling is forgiven, company type and other names are not', () => {
  const r = (a, b, c) => V.nameMatch(a, b, c).result;
  assert.equal(r('Sample HVAC Company', 'Sample HVAC Co.'), 'match');
  assert.equal(r('The Sample HVAC Co', 'Sample HVAC Co'), 'match');
  assert.equal(r('Smith L.L.C.', 'Smith LLC'), 'match');
  assert.equal(r('Smith & Sons Inc', 'Smith and Sons, Inc.'), 'match');
  assert.equal(r('Bluegate Freight Inc', 'Bluegate Freight LLC'), 'entity');
  assert.equal(r('Cool Air', 'Sample HVAC Co', 'Cool Air'), 'dba');
  assert.equal(r('Sample Heating & Air LLC', 'Sample HVAC Co'), 'mismatch');
  assert.equal(r('', 'Sample HVAC Co'), 'missing');
  assert.equal(r('Sample HVAC Co', ''), 'no-w9');
  assert.equal(V.nameMatch('Sample HVAC Co', 'Sample HVAC Co').ok, true);
});

test('COI named insured: dba names and a missing company type are not called two companies', () => {
  const r = (a, b, c) => V.nameMatch(a, b, c).result;
  assert.equal(r('Sam Example dba Sample HVAC', 'Sam Example', 'Sample HVAC'), 'match');
  assert.equal(r('Sam Example d/b/a Sample HVAC', 'Sam Example'), 'match');
  assert.equal(r('Bluegate Freight', 'Bluegate Freight LLC'), 'suffix-missing');
  assert.equal(r('Bluegate Freight LLC', 'Bluegate Freight'), 'suffix-missing');
  assert.equal(r('Bluegate Freight Inc', 'Bluegate Freight LLC'), 'entity');
});
