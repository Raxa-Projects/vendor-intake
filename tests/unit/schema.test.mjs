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

test('accepted group without decidedBy is rejected', () => {
  const doc = structuredClone(sample);
  doc.groups[0].status = 'accepted';
  assert.equal(reqSchema(doc), false);
  doc.groups[0].decidedBy = { name: 'Pat Example', title: 'Risk Manager', at: '2026-12-11T10:00:00Z' };
  assert.ok(reqSchema(doc), errs(reqSchema));
});

test('not-required group needs a reason', () => {
  const doc = structuredClone(sample);
  Object.assign(doc.groups[4], { status: 'not-required', decidedBy: { name: 'Pat Example', title: 'Risk Manager' } });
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
    fmcsaLookups: false, trackAllPolicies: false, approvals: { exceptionApprovers: 1, tier3SecondSignoff: false },
    reviewers: [{ name: 'Pat Example', title: 'Risk Manager' }]
  };
  assert.ok(settingsSchema(s), errs(settingsSchema));
  assert.equal(settingsSchema({ ...s, vendorTypes: [] }), false);
  assert.equal(settingsSchema({ ...s, company: { name: 'X', state: 'California' } }), false);
});
