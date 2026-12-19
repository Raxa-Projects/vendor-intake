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

test('no insurance rules are in the gap list', () => {
  const src = readFileSync(new URL('../../src/js/vendor.js', import.meta.url), 'utf8');
  const body = src.slice(src.indexOf('function findGaps'), src.indexOf('tax id format check'));
  assert.ok(!/insur|coi|certificate|limit/i.test(body.replace('Insurance is not checked here', '')));
});
