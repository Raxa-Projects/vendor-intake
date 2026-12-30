import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const Ajv2020 = require('ajv/dist/2020').default;
const addFormats = require('ajv-formats').default;

const ajv = new Ajv2020({ allErrors: true, strict: true, strictRequired: false, allowUnionTypes: true });
addFormats(ajv);
const reqSchema = ajv.compile(require('../../schemas/insurance-requirements.schema.json'));
const settingsSchema = ajv.compile(require('../../schemas/settings.schema.json'));
const sample = require('../../samples/insurance-requirements.sample.json');
const errs = (v) => JSON.stringify(v.errors, null, 1);

test('shipped sample matches the requirements schema', () => {
  assert.ok(reqSchema(sample), errs(reqSchema));
});

test('a requirements file saved before basis was added still passes', () => {
  const doc = structuredClone(sample);
  for (const x of doc.groups.flatMap(g => [...g.lines, ...g.conditions])) delete x.basis;
  assert.ok(reqSchema(doc), errs(reqSchema));
});

test('accepted group without decidedBy is rejected', () => {
  const doc = structuredClone(sample);
  doc.groups[0].status = 'accepted';
  assert.equal(reqSchema(doc), false);
  doc.groups[0].decidedBy = { name: 'John Doe', title: 'Risk Manager', at: '2026-12-11T10:00:00Z' };
  assert.ok(reqSchema(doc), errs(reqSchema));
});

test('not-required group needs a reason', () => {
  const doc = structuredClone(sample);
  Object.assign(doc.groups[4], { status: 'not-required', decidedBy: { name: 'John Doe', title: 'Risk Manager' } });
  assert.equal(reqSchema(doc), false);
  doc.groups[4].notRequiredReason = 'We do not use brokers.';
  assert.ok(reqSchema(doc), errs(reqSchema));
});

test('if-applicable line needs a trigger; service providers need a tier', () => {
  const doc = structuredClone(sample);
  delete doc.groups[0].lines.find(l => l.requirement === 'if-applicable').appliesWhen;
  assert.equal(reqSchema(doc), false);
  const doc2 = structuredClone(sample);
  doc2.groups[0].tier = null;
  assert.equal(reqSchema(doc2), false);
  const doc3 = structuredClone(sample);
  doc3.groups[3].tier = 2;
  assert.equal(reqSchema(doc3), false, 'carriers have no tier');
});

test('source links must be https', () => {
  const doc = structuredClone(sample);
  doc.sources.SAN.url = 'http://example.com';
  assert.equal(reqSchema(doc), false);
});

test('settings schema accepts the defaults the setup screen writes', () => {
  const s = {
    schemaVersion: '1.0', kind: 'vendor-intake/settings', createdAt: '2026-12-11T10:00:00Z',
    company: { name: 'Sample Facilities Co', state: 'CA' }, vendorTypes: ['service-provider'],
    fmcsaLookups: false, trackAllPolicies: false, approvals: { exceptionApprovers: 1, tier3SecondSignoff: false, approvers: [{ title: 'Vice President of Operations' }] },
    reviewers: [{ name: 'John Doe', title: 'Risk Manager' }]
  };
  assert.ok(settingsSchema(s), errs(settingsSchema));
  assert.equal(settingsSchema({ ...s, vendorTypes: [] }), false);
  assert.ok(settingsSchema({ ...s, work: { type: 'trucking', tolerance: 'balanced', setAt: '2026-12-28T01:00:00Z', setBy: { name: 'John Doe', title: 'Risk Manager' } } }), errs(settingsSchema));
  assert.equal(settingsSchema({ ...s, work: { type: 'trucking', tolerance: 'balanced', umbrella: 5000000 } }), false, 'limits live in the requirements, not in settings');
  assert.equal(settingsSchema({ ...s, company: { name: 'X', state: 'California' } }), false);
});

const subSchema = ajv.compile(require('../../schemas/submission.schema.json'));
const eventSchema = ajv.compile(require('../../schemas/vendor-event.schema.json'));
const subSample = require('../../samples/submission.sample.json');

test('sample submission matches its schema; a full tax id or account number is refused', () => {
  assert.ok(subSchema(subSample), errs(subSchema));
  const a = structuredClone(subSample); a.tax.tinLast4 = '123456789';
  assert.equal(subSchema(a), false);
  const b = structuredClone(subSample); b.payment.last4 = '000123456789';
  assert.equal(subSchema(b), false);
  const c = structuredClone(subSample); c.tax.tin = '12-3456789';
  assert.equal(subSchema(c), false, 'no field for a full tax id');
});

test('vendor events: invites carry a form and passphrase; callbacks use a number on file', () => {
  const by = { name: 'Jane Doe', title: 'Office Manager' };
  const inv = { schemaVersion: '1.0', kind: 'vendor-intake/event', type: 'invited', at: '2026-12-15T10:00:00Z', vendorId: 'V-0001',
    vendorName: 'Sample HVAC Co', vendorType: 'service-provider', formId: 'V-0001-a1', passphrase: 'ABCD-EFGH-JKLM', by };
  assert.ok(eventSchema(inv), errs(eventSchema));
  assert.equal(eventSchema({ ...inv, passphrase: undefined }), false);
  const cb = { schemaVersion: '1.0', kind: 'vendor-intake/event', type: 'bank-callback-logged', at: '2026-12-15T10:00:00Z', vendorId: 'V-0001', by,
    number: '(555) 010-0111', numberSource: 'on-file', outcome: 'Confirmed' };
  assert.ok(eventSchema(cb), errs(eventSchema));
  assert.equal(eventSchema({ ...cb, numberSource: 'from-request' }), false);
  const coi = { schemaVersion: '1.0', kind: 'vendor-intake/event', type: 'coi-checked', at: '2026-12-15T10:00:00Z', vendorId: 'V-0001', by,
    groupId: 'service-provider-tier-1', requirementsVersion: 1, coi: { insuredName: 'Sample HVAC Co', checkedOn: '2026-12-15', policies: {}, conditions: {} },
    result: { overall: 'needs-info', lines: [], conditions: [] }, nameMatch: { result: 'match', ok: true } };
  assert.ok(eventSchema(coi), errs(eventSchema));
  assert.equal(eventSchema({ ...coi, requirementsVersion: undefined }), false, 'a COI check records the requirements version it was judged against');
});

test('vendor events: decisions and additional approver sign-offs', () => {
  const by = { name: 'Jane Doe', title: 'Office Manager' };
  const ev = { schemaVersion: '1.0', kind: 'vendor-intake/event', type: 'decision-made', at: '2026-12-22T10:00:00Z', vendorId: 'V-0005', by,
    decision: 'approve-exception', checked: [], exception: { items: [{ id: 'coi:cgl', text: 'General liability' }], reason: 'Only electrician available.', endsOn: '2027-02-20' },
    signoff: { name: 'Jane Doe', title: 'Office Manager', role: 'reviewer', at: '2026-12-22T10:00:00Z' }, route: [{ title: 'Vice President of Operations' }] };
  assert.ok(eventSchema(ev), errs(eventSchema));
  assert.equal(eventSchema({ ...ev, signoff: undefined }), false, 'an exception is signed');
  assert.equal(eventSchema({ ...ev, decision: 'not-approved', exception: undefined }), false, 'no comes with a reason');
  assert.ok(eventSchema({ schemaVersion: '1.0', kind: 'vendor-intake/event', type: 'decision-made', at: '2026-12-22T10:00:00Z', vendorId: 'V-0005', by, decision: 'needs-info', needs: 'A new COI.' }), errs(eventSchema));
  const sign = { schemaVersion: '1.0', kind: 'vendor-intake/event', type: 'approval-signed', at: '2026-12-23T10:00:00Z', vendorId: 'V-0005',
    by: { name: 'John Doe', title: 'Vice President of Operations' }, step: 0, title: 'Vice President of Operations', approve: true };
  assert.ok(eventSchema(sign), errs(eventSchema));
  assert.equal(eventSchema({ ...sign, approve: false }), false, 'a no from an approver says why');
});

test('settings accept the vendor contact and reviewer roles', () => {
  const s = { schemaVersion: '1.0', kind: 'vendor-intake/settings', createdAt: '2026-12-15T10:00:00Z',
    company: { name: 'Sample Manufacturing Co', contactEmail: 'ap@samplemfg.example', contactPhone: '(555) 010-0142' },
    vendorTypes: ['service-provider'], fmcsaLookups: false, trackAllPolicies: false, approvals: { exceptionApprovers: 1, tier3SecondSignoff: false },
    reviewers: [{ name: 'Jane Doe', title: 'Office Manager', role: 'reviewer' }] };
  assert.ok(settingsSchema(s), errs(settingsSchema));
});
