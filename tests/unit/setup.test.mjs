import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const U = require('../../src/js/setup.js');
const R = require('../../src/js/rules.js');
const SAMPLE = require('../../samples/insurance-requirements.sample.json');
const group = id => structuredClone(SAMPLE.groups.find(g => g.id === id));
const M = 1000000;

test('the kind of work sets the risk level; trucking is high', () => {
  assert.equal(U.workType('trucking').risk, 'high');
  assert.equal(U.workType('offices').risk, 'low');
  assert.equal(U.workType('nope'), null);
  assert.deepEqual(U.WORK_TYPES.map(w => w.id), ['trucking', 'construction', 'manufacturing', 'property', 'offices']);
});

test('the umbrella slider stops at $1M and suggests $5M for high-risk work', () => {
  assert.equal(U.LADDERS.umbrella[0], 1 * M);
  assert.equal(U.UMBRELLA_FLOOR, 1 * M);
  const mc = group('motor-carrier');
  const um = U.slidersFor(mc, 'high').find(s => s.line === 'umbrella');
  assert.equal(um.ladderValues[um.base], 5 * M);
  assert.equal(um.ladderValues[U.slidersFor(mc, 'low').find(s => s.line === 'umbrella').base], 1 * M);
  /* Careful goes one step up, Take more risk one step down, never under the floor. */
  assert.equal(um.ladderValues[U.startIndex(um, 'careful')], 10 * M);
  assert.equal(um.ladderValues[U.startIndex(um, 'more')], 4 * M);
  const low = U.slidersFor(mc, 'low').find(s => s.line === 'umbrella');
  assert.equal(low.ladderValues[U.startIndex(low, 'more')], 1 * M);
});

test('$5M is for motor carriers only; other groups start at $2M in high-risk work', () => {
  const um = g => U.slidersFor(group(g), 'high').find(s => s.line === 'umbrella');
  const mc = um('motor-carrier');
  assert.equal(mc.ladderValues[mc.base], 5 * M);
  assert.equal(mc.suggested, 5 * M);
  for (const id of ['service-provider-tier-1', 'service-provider-tier-2', 'service-provider-tier-3']) {
    const sp = um(id);
    assert.equal(sp.ladderValues[sp.base], 2 * M, id);
    assert.equal(sp.suggested, 2 * M, id + ' mark');
  }
  assert.equal(U.umbrellaSuggestion(group('service-provider-tier-1'), 'medium'), 2 * M);
  assert.equal(U.umbrellaSuggestion(group('service-provider-tier-1'), 'low'), 1 * M);
  assert.equal(U.umbrellaSuggestion(group('motor-carrier'), 'medium'), 2 * M);
});

test('other sliders start at the group\'s own targets and skip lines not asked for', () => {
  const mc = group('motor-carrier');
  const s = U.slidersFor(mc, 'high');
  assert.deepEqual(s.map(x => x.line), ['umbrella', 'cgl', 'auto', 'cargo']);
  assert.equal(s.find(x => x.line === 'cargo').ladderValues[s.find(x => x.line === 'cargo').base], 100000);
  const bf = U.slidersFor(group('broker-forwarder'), 'high').map(x => x.line);
  assert.deepEqual(bf, ['cgl', 'contingent-auto', 'contingent-cargo'], 'no umbrella line, no umbrella slider');
  assert.equal(U.snap(U.LADDERS.liability, 800000), 1, 'between steps snaps to the nearest');
});

test('only what moved becomes a change; the umbrella is turned on with a $1M minimum', () => {
  const mc = group('motor-carrier');
  const s = U.slidersFor(mc, 'high');
  const values = Object.fromEntries(s.map(x => [x.line + '.' + x.key, x.ladderValues[x.base]]));
  const ch = U.changesFor(mc, s, values);
  assert.deepEqual(ch, [{ line: 'umbrella', key: 'each-occurrence', target: 5 * M, minimum: 1 * M, requirement: 'always' }]);
  values['cargo.cargo-per-load'] = 250000;
  assert.deepEqual(U.changesFor(mc, s, values)[1], { line: 'cargo', key: 'cargo-per-load', target: 250000, minimum: 250000 });
  const out = U.applyChanges(mc, U.changesFor(mc, s, values));
  const um = out.lines.find(l => l.id === 'umbrella');
  assert.equal(um.requirement, 'always');
  assert.equal(um.basis, 'author-opinion', 'shown as the author\'s opinion, not a sourced number');
  assert.match(um.note, /not a sourced number/);
  assert.equal(R.evaluateLimit(500000, um.limits[0]), 'fail', 'less than $1M fails and goes to the exception approver');
  assert.equal(R.evaluateLimit(2 * M, um.limits[0]), 'below-target', 'between $1M and the target is a business decision');
  const probs = R.checkVersion(Object.assign({}, SAMPLE, { groups: [Object.assign({}, out, { status: 'edited' })] }));
  assert.deepEqual(probs.filter(p => /Umbrella|Cargo/.test(p)), [], 'what Setup fills in passes the editor\'s own checks');
  assert.equal(mc.lines.find(l => l.id === 'umbrella').requirement, 'not-required', 'the group itself is not changed');
  /* An umbrella already asked for at the same amount is no change. */
  assert.deepEqual(U.changesFor(out, U.slidersFor(out, 'high'), { 'umbrella.each-occurrence': 5 * M }), []);
});

test('a lower target pulls the minimum down with it, never above the target', () => {
  const g = group('service-provider-tier-3');
  const s = U.slidersFor(g, 'medium');
  const ch = U.changesFor(g, s, { 'cgl.each-occurrence': 1 * M });
  assert.deepEqual(ch, [{ line: 'cgl', key: 'each-occurrence', target: 1 * M, minimum: 1 * M }]);
  const cy = structuredClone(g); cy.lines.find(l => l.id === 'cgl').limits[0].minimum = 1 * M;
  assert.equal(U.changesFor(cy, s, { 'cgl.each-occurrence': 3 * M })[0].minimum, 1 * M, 'a separate minimum stays');
  assert.equal(U.money(5 * M), '$5M');
  assert.equal(U.money(150000), '$150k');
});
