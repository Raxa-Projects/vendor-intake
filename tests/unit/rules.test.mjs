import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const R = require('../../src/js/rules.js');
const sample = require('../../samples/insurance-requirements.sample.json');

const M = 1_000_000;

test('limit at or above target passes, between is below target, under minimum fails', () => {
  const req = { target: 5 * M, minimum: 1 * M };
  assert.equal(R.evaluateLimit(5 * M, req), 'pass');
  assert.equal(R.evaluateLimit(6 * M, req), 'pass');
  assert.equal(R.evaluateLimit(2 * M, req), 'below-target');
  assert.equal(R.evaluateLimit(1 * M, req), 'below-target');
  assert.equal(R.evaluateLimit(999_999, req), 'fail');
});

test('target and minimum the same means no below-target band', () => {
  const req = { target: 1 * M, minimum: 1 * M };
  assert.equal(R.evaluateLimit(1 * M, req), 'pass');
  assert.equal(R.evaluateLimit(900_000, req), 'fail');
});

test('missing vendor value needs info; no requirement is n/a', () => {
  assert.equal(R.evaluateLimit(null, { target: M, minimum: M }), 'needs-info');
  assert.equal(R.evaluateLimit('', { target: M, minimum: M }), 'needs-info');
  assert.equal(R.evaluateLimit(M, { target: null, minimum: null }), 'n-a');
});

test('umbrella fills per-occurrence limits of lines it counts toward', () => {
  assert.equal(R.withUmbrella('auto', 'combined-single-limit', M, 5 * M, ['cgl', 'auto']), 6 * M);
  assert.equal(R.withUmbrella('cgl', 'general-aggregate', 2 * M, 5 * M, ['cgl', 'auto']), 2 * M);
  assert.equal(R.withUmbrella('wc-el', 'el-each-accident', M, 5 * M, ['cgl', 'auto']), M);
});

test("Daniel's example: $1M auto with $1M umbrella against $6M target / $2M minimum is below target", () => {
  const filled = R.withUmbrella('auto', 'combined-single-limit', M, M, ['cgl', 'auto']);
  assert.equal(R.evaluateLimit(filled, { target: 6 * M, minimum: 2 * M }), 'below-target');
});

test('worst result wins', () => {
  assert.equal(R.worst(['pass', 'below-target', 'pass']), 'below-target');
  assert.equal(R.worst(['pass', 'fail', 'needs-info']), 'fail');
  assert.equal(R.worst([]), 'n-a');
});

test('AM Best compares rating then size class', () => {
  const rule = { target: { rating: 'A-', size: 'VII' }, minimum: { rating: 'B+', size: 'VI' } };
  assert.equal(R.evaluateAmBest({ rating: 'A', size: 'X' }, rule), 'pass');
  assert.equal(R.evaluateAmBest({ rating: 'A-', size: 'VI' }, rule), 'below-target');
  assert.equal(R.evaluateAmBest({ rating: 'B+', size: 'VI' }, rule), 'below-target');
  assert.equal(R.evaluateAmBest({ rating: 'B', size: 'XV' }, rule), 'fail');
  assert.equal(R.evaluateAmBest(null, rule), 'needs-info');
});

test('score bands, industry cap and currency decay', () => {
  assert.equal(R.band(10), 'strong'); assert.equal(R.band(7), 'good'); assert.equal(R.band(5), 'fair');
  assert.equal(R.band(3), 'weak'); assert.equal(R.band(2), 'dont-ship');
  const s = { authority: 4, currency: 2, consensus: 2, fit: 2, checkedOn: '2026-12-09' };
  assert.equal(R.scoreTotal(s, { today: '2027-06-01' }).total, 10);
  assert.equal(R.scoreTotal(s, { today: '2027-12-09' }).total, 9);
  const ind = { authority: 1, currency: 2, consensus: 2, fit: 2, checkedOn: '2026-12-09' };
  assert.equal(R.scoreTotal(ind, { today: '2026-12-10', industryOnly: true }).total, 6);
});

test('weak scores are not prefilled', () => {
  assert.equal(R.prefillAllowed({ total: 5 }), true);
  assert.equal(R.prefillAllowed({ total: 4 }), false);
  assert.equal(R.prefillAllowed(undefined), false);
});

test('every stored sample score matches its parts and the rubric', () => {
  for (const g of sample.groups) for (const item of [...g.lines, ...g.conditions]) {
    if (!item.score) continue;
    const codes = (item.sources || []).map(s => s.code);
    const industryOnly = codes.length > 0 && codes.every(c => sample.sources[c].industryOnly);
    const r = R.scoreTotal(item.score, { today: '2026-12-11', industryOnly });
    assert.equal(item.score.total, r.total, `${g.id} ${item.id}`);
    assert.equal(item.score.band, r.band, `${g.id} ${item.id}`);
    const minAuth = Math.min(...codes.map(c => sample.sources[c].authority));
    assert.equal(item.score.authority, minAuth, `${g.id} ${item.id} takes the lowest source authority`);
  }
});

test('shipped sample passes the extra checks and every group starts as a sample', () => {
  assert.deepEqual(R.checkVersion(sample), []);
  assert.ok(sample.groups.every(g => g.status === 'sample'));
});

test('checkVersion catches minimum above target and accepted groups with blank targets', () => {
  const doc = structuredClone(sample);
  doc.groups[0].lines[0].limits[0].minimum = 3 * M;
  assert.match(R.checkVersion(doc).join(' '), /minimum accepted is higher than the target/);
  const doc2 = structuredClone(sample);
  const carrier = doc2.groups.find(g => g.id === 'motor-carrier');
  carrier.status = 'accepted';
  carrier.decidedBy = { name: 'Pat Example', title: 'Risk Manager' };
  // "Company sets" lines must get an amount, or be marked not required, before acceptance.
  assert.match(R.checkVersion(doc2).join(' '), /Pollution liability.*needs a target/);
  carrier.lines.find(l => l.id === 'pollution').requirement = 'not-required';
  assert.deepEqual(R.checkVersion(doc2), [], 'not-required lines with blank values are fine');
});

test('invite gate stays locked until every group of the type is decided', () => {
  const doc = structuredClone(sample);
  assert.equal(R.inviteGate(doc, 'service-provider').open, false);
  assert.equal(R.inviteGate(doc, 'service-provider').waiting.length, 3);
  for (const g of doc.groups) if (g.vendorType === 'service-provider') g.status = 'accepted';
  doc.groups[2].status = 'not-required';
  assert.equal(R.inviteGate(doc, 'service-provider').open, true);
  assert.equal(R.inviteGate(doc, 'motor-carrier').open, false);
});

test('nextVersion numbers up and records who saved it', () => {
  const v1 = R.nextVersion(sample, sample.groups, { name: 'Pat Example', title: 'Risk Manager' }, 'note', new Date('2026-12-11T10:00:00Z'));
  assert.equal(v1.version, 1); assert.equal(v1.previousVersion, 0);
  assert.equal(v1.savedBy.name, 'Pat Example');
  assert.equal(R.nextVersion(v1, v1.groups, { name: 'A', title: 'B' }).version, 2);
  assert.equal(sample.version, 0, 'sample untouched');
});

test('renewal date is the earliest main-coverage expiry', () => {
  const sp = sample.groups.find(g => g.id === 'service-provider-tier-2');
  const pol = { 'wc-el': '2027-05-01', cgl: '2027-03-01', auto: '2027-01-15', umbrella: '2026-12-31' };
  assert.equal(R.renewalDate(sp, pol).date, '2027-03-01');
  assert.equal(R.renewalDate(sp, pol, { drivesForWork: true }).date, '2027-01-15');
  assert.equal(R.renewalDate(sp, pol, { trackAllPolicies: true }).date, '2026-12-31');
  const carrier = sample.groups.find(g => g.id === 'motor-carrier');
  assert.equal(R.renewalDate(carrier, pol).date, '2027-01-15');
  const broker = sample.groups.find(g => g.id === 'broker-forwarder');
  assert.equal(R.renewalDate(broker, { professional: '2027-08-01', 'contingent-auto': '2027-02-01' }).date, '2027-08-01');
});

test('money formatting and parsing', () => {
  assert.equal(R.money(1_000_000), '$1M'); assert.equal(R.money(1_500_000), '$1.5M');
  assert.equal(R.money(500_000), '$500k'); assert.equal(R.money(75_000), '$75k'); assert.equal(R.money(null), '');
  assert.equal(R.parseMoney('1M'), M); assert.equal(R.parseMoney('$1.5m'), 1_500_000);
  assert.equal(R.parseMoney('500k'), 500_000); assert.equal(R.parseMoney('$250,000'), 250_000);
  assert.equal(R.parseMoney(''), null); assert.ok(Number.isNaN(R.parseMoney('lots')));
});
