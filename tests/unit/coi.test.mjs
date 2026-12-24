import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const C = require('../../src/js/coi.js');
const V = require('../../src/js/vendor.js');

const fresh = () => JSON.parse(readFileSync(new URL('../../samples/insurance-requirements.sample.json', import.meta.url), 'utf8'));
const group = (id, status = 'accepted') => { const g = fresh().groups.find(x => x.id === id); g.status = status; return g; };
const co = { name: 'Sample Manufacturing Co' };
const opts = { vendorName: 'Sample HVAC Co', today: '2026-12-16' };

test('no sample until the group is accepted or edited, and none when no insurance is asked', () => {
  assert.equal(C.sampleSpec(group('service-provider-tier-2', 'sample'), co, opts), null);
  assert.equal(C.sampleSpec(group('service-provider-tier-2', 'not-required'), co, opts), null);
  assert.equal(C.sampleSpec(null, co, opts), null);
  assert.ok(C.sampleSpec(group('service-provider-tier-2', 'edited'), co, opts));
  const g = group('service-provider-tier-2');
  for (const l of g.lines) l.requirement = 'not-required';
  assert.equal(C.sampleSpec(g, co, opts), null);
});

test('a tier asks for insurance only when it is in force and at least one coverage is required', () => {
  assert.equal(C.asks(group('service-provider-tier-2')), true);
  assert.equal(C.asks(group('service-provider-tier-2', 'edited')), true);
  assert.equal(C.asks(group('service-provider-tier-2', 'sample')), false, 'nobody has decided it yet');
  assert.equal(C.asks(group('service-provider-tier-2', 'not-required')), false);
  assert.equal(C.asks(null), false);
  const off = group('service-provider-tier-2', 'edited');
  for (const l of off.lines) l.requirement = 'not-required';
  assert.equal(C.asks(off), false, 'in force, but every coverage is set to Not required');
  /* The sample certificate and "asks" must never disagree: a form has an Insurance step exactly when the tier asks. */
  for (const g of [group('service-provider-tier-1'), group('service-provider-tier-3', 'edited'), group('motor-carrier'), off, group('service-provider-tier-1', 'sample'), group('service-provider-tier-1', 'not-required')])
    assert.equal(C.sampleSpec(g, co, opts) !== null, C.asks(g), g.id + ' ' + g.status);
});

test('whether any coverage is required does not depend on who has decided the tier', () => {
  assert.equal(C.anyRequired(group('service-provider-tier-2', 'sample')), true, 'a tier nobody has decided yet still lists coverages to check');
  assert.equal(C.anyRequired(group('service-provider-tier-2')), true);
  const off = group('service-provider-tier-2', 'sample');
  for (const l of off.lines) l.requirement = 'not-required';
  assert.equal(C.anyRequired(off), false);
  assert.equal(C.anyRequired(null), false);
  assert.equal(C.anyRequired({ id: 'x' }), false, 'a group with no lines at all');
});

/* Sets of requirements for the two tests below. */
const decided = () => { const d = fresh(); for (const g of d.groups) g.status = 'accepted'; return d.groups; };
const emptyTier1 = (status = 'edited') => { const g = decided(); for (const l of g[0].lines) l.requirement = 'not-required'; g[0].status = status; return g; };
const T1 = 'service-provider-tier-1', T2 = 'service-provider-tier-2', T3 = 'service-provider-tier-3';

test('a certificate can be checked against any tier of the vendor type that is not set aside and asks for a coverage', () => {
  const ids = groups => C.coiGroups(groups, 'service-provider').map(g => g.id);
  assert.equal(decided()[0].id, T1);
  assert.deepEqual(ids(decided()), [T1, T2, T3], 'the ordinary case');
  assert.deepEqual(C.coiGroups(decided(), 'motor-carrier').map(g => g.id), ['motor-carrier'], 'other vendor types stay out');
  assert.deepEqual(ids(emptyTier1()), [T2, T3], 'a tier with every coverage off is not offered');
  const gone = decided(); gone[2].status = 'not-required';
  assert.deepEqual(ids(gone), [T1, T2], 'nor is a tier that was set aside');
  const none = decided(); for (const g of none) if (g.vendorType === 'service-provider') g.status = 'not-required';
  assert.deepEqual(ids(none), []);
  assert.deepEqual(ids(fresh().groups), [T1, T2, T3], 'tiers nobody has decided yet can be checked against (the made-up sample vendors)');
  assert.deepEqual(ids(null), []);
});

test('a vendor needs a certificate check unless they were invited under a tier that asks for nothing', () => {
  const needed = (groups, own, checked) => C.coiNeeded(groups, 'service-provider', own, checked);
  assert.equal(needed(decided(), T2, null), true, 'the ordinary case');
  /* Tier 1 in force with every coverage off, Tiers 2 and 3 asking. */
  assert.equal(needed(emptyTier1(), T1, null), false, 'invited under the tier that asks for nothing');
  assert.equal(needed(emptyTier1(), T2, null), true, 'invited under a tier that asks');
  assert.equal(needed(emptyTier1(), null, null), true, 'no tier on record: held to the tiers that ask, as before');
  /* The reviewer can still check such a vendor against a tier that asks, when their work has changed. That check counts. */
  assert.equal(needed(emptyTier1(), T1, T2), true, 'checked against a tier that asks');
  assert.equal(needed(emptyTier1(), T1, T1), false, 'an old check against the tier that now asks for nothing does not bring the need back');
  /* "In force" matters: the vendor's tier has every coverage off but was then set aside, so the tiers still asking apply. */
  assert.equal(needed(emptyTier1('not-required'), T1, null), true);
  const gone = decided(); gone[2].status = 'not-required';
  assert.equal(needed(gone, T3, null), true, 'own tier set aside while others ask');
  /* Nothing asks at all. */
  const none = decided(); for (const g of none) if (g.vendorType === 'service-provider') g.status = 'not-required';
  assert.equal(needed(none, null, null), false);
  assert.equal(needed(none, T1, T2), false, 'not even with an old check on file');
  const only = emptyTier1(); only[1].status = 'not-required'; only[2].status = 'not-required';
  assert.equal(needed(only, T1, null), false);
  assert.equal(needed(only, null, null), false);
  assert.equal(needed(fresh().groups, null, null), true, 'the made-up sample vendors, nothing decided');
});

test('tier 2 sample names the company as additional insured with the target limits', () => {
  const s = C.sampleSpec(group('service-provider-tier-2'), co, opts);
  assert.equal(s.holder, 'Sample Manufacturing Co');
  assert.equal(s.insured, 'Sample HVAC Co');
  assert.deepEqual(s.rows.map(r => r.id), ['cgl', 'auto', 'wc-el']);
  assert.deepEqual(s.rows[0].limits, ['$1M each occ.', '$2M aggregate', '$2M products and completed ops']);
  assert.deepEqual(s.rows[2].limits.slice(0, 2), ['Statutory', '$1M EL each accident']);
  assert.match(s.description, /^Sample Manufacturing Co, its officers and employees are additional insureds on general liability \(ongoing and completed work\) and auto liability, on a primary and noncontributory basis, as required by written contract\./);
  assert.match(s.description, /Waiver of subrogation in favor of Sample Manufacturing Co applies to general liability, auto liability and workers' comp\./);
  assert.ok(s.endorsements.includes('Additional insured endorsement, completed work (CG 20 37 or equivalent)'));
  assert.ok(s.endorsements.some(e => /Notice of cancellation endorsement \(30 days\)/.test(e)));
  assert.ok(s.sentBack[0].startsWith('Sample Manufacturing Co named only as certificate holder'));
  assert.ok(s.accepted.includes('Insurers rated A- VII or better by AM Best'));
  assert.equal(s.rows[0].dates, '01/01/26 to 01/01/27');
});

test('lines that apply only sometimes say when', () => {
  const s = C.sampleSpec(group('service-provider-tier-1'), co, opts);
  assert.deepEqual(s.rows.map(r => r.id), ['cgl', 'wc-el']);
  const auto = s.ifApplicable.find(r => r.id === 'auto');
  assert.equal(auto.when, 'you bring vehicles onto their sites');
  assert.ok(!s.endorsements.some(e => /completed work/.test(e)), 'tier 1 does not ask for completed ops');
  assert.match(s.description, /Coverage is primary and noncontributory on general liability and auto liability\./);
});

test('limits and statuses follow edits the company made', () => {
  const g = group('service-provider-tier-2', 'edited');
  g.lines.find(l => l.id === 'cgl').limits[0].target = 5000000;
  const s = C.sampleSpec(g, co, opts);
  assert.equal(s.rows[0].limits[0], '$5M each occ.');
});

test('motor carrier and broker samples carry their own lines', () => {
  const m = C.sampleSpec(group('motor-carrier'), co, opts);
  assert.ok(m.rows.some(r => r.id === 'cargo' && r.limits[0] === '$100k per load'));
  assert.equal(m.ifApplicable[0].when, 'you haul hazardous materials');
  const b = C.sampleSpec(group('broker-forwarder'), co, opts);
  assert.ok(b.rows.some(r => r.id === 'broker-bond' && r.limits[0] === '$75k bond or trust'));
  assert.equal(b.ifApplicable.find(r => r.id === 'wc-el').when, 'you have employees');
});

test('sample HTML escapes everything and says it is not an ACORD form', () => {
  const s = C.sampleSpec(group('service-provider-tier-2'), { name: '<img src=x onerror=alert(1)> & Co' }, { vendorName: '"Quote" <b>Vendor</b>', today: '2026-12-16' });
  const html = C.sampleHtml(s);
  assert.ok(!html.includes('<img src=x'));
  assert.ok(!html.includes('<b>Vendor'));
  assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt; &amp; Co'));
  assert.ok(html.includes('&quot;Quote&quot;'));
  assert.match(html, /not an ACORD form/);
  assert.match(html, /SAMPLE/);
  assert.match(html, /Content-Security-Policy/);
  assert.ok(!/<script/i.test(html));
  assert.equal(C.sampleHtml(null), '');
  assert.equal(C.bodyHtml(null), '');
});

test('vendor terms put the company name in and cover the common insurance words', () => {
  const t = C.vendorTerms('Sample Manufacturing Co');
  const ids = t.map(x => x.id);
  for (const id of ['coi', 'additional-insured', 'endorsement', 'primary-noncontributory', 'waiver-of-subrogation', 'notice-of-cancellation'])
    assert.ok(ids.includes(id), id);
  assert.match(t.find(x => x.id === 'additional-insured').text, /Adds Sample Manufacturing Co to your policy/);
  assert.ok(t.every(x => !x.text.includes('{co}')));
  assert.match(C.vendorTerms().find(x => x.id === 'additional-insured').text, /the company/);
  for (const r of C.TERMS) for (const k of ['term', 'vendor', 'what', 'asked', 'watch']) assert.ok(r[k], r.id + ' ' + k);
});

test('the vendor summary keeps the requirements group from the invite and any new form', () => {
  const who = { name: 'Jane Doe', title: 'Office Manager' };
  const inv = { type: 'invited', at: '2026-12-01T10:00:00.000Z', vendorId: 'V-0007', vendorName: 'Sample Landscaping', vendorType: 'service-provider', by: who, formId: 'a', passphrase: 'ABCD-EFGH-JKLM', requirementsGroup: 'service-provider-tier-1' };
  assert.equal(V.summarize([inv]).requirementsGroup, 'service-provider-tier-1');
  const again = { type: 'form-reissued', at: '2026-12-05T10:00:00.000Z', vendorId: 'V-0007', by: who, formId: 'b', passphrase: 'ABCD-EFGH-JKLN', requirementsGroup: 'service-provider-tier-2' };
  assert.equal(V.summarize([inv, again]).requirementsGroup, 'service-provider-tier-2');
  const old = Object.assign({}, inv); delete old.requirementsGroup;
  assert.equal(V.summarize([old]).requirementsGroup, null);
  /* The record follows the form the vendor now has. A new form that asks for no insurance clears the tier. */
  const none = { type: 'form-reissued', at: '2026-12-08T10:00:00.000Z', vendorId: 'V-0007', by: who, formId: 'c', passphrase: 'ABCD-EFGH-JKLP', requirementsGroup: null };
  assert.equal(V.summarize([inv, again, none]).requirementsGroup, null, 'the latest form asks for nothing');
  /* A new-form record from before the tier was written down says nothing, so the earlier tier stands. */
  const silent = { type: 'form-reissued', at: '2026-12-09T10:00:00.000Z', vendorId: 'V-0007', by: who, formId: 'd', passphrase: 'ABCD-EFGH-JKLQ' };
  assert.equal(V.summarize([inv, again, silent]).requirementsGroup, 'service-provider-tier-2');
});

test('every vendor form step has short help with the company name filled in', () => {
  for (const step of V.stepsFor({ insurance: {} })) {
    const items = C.stepHelp(step, 'Sample Manufacturing Co');
    assert.ok(items.length >= 2 && items.length <= 3, step);
    for (const i of items) {
      assert.ok(i.term && i.text, step);
      assert.ok(!i.text.includes('{co}'), step);
      assert.ok(i.text.split(/\s+/).length <= 40, step + ': keep it short');
    }
  }
  assert.match(C.stepHelp('payment', 'Sample Manufacturing Co')[1].text, /Sample Manufacturing Co calls you/);
  assert.deepEqual(C.stepHelp('nope', 'X'), []);
});

test('every service-provider tier says who fits, and older saved versions fall back to the sample text', () => {
  const sample = fresh().groups;
  for (const g of sample.filter(x => x.tier)) {
    assert.ok(g.whoFits.summary.length > 10, g.id + ' has a summary');
    assert.ok(g.whoFits.examples.length >= 3, g.id + ' has examples');
  }
  const own = group('service-provider-tier-2', 'edited');
  own.whoFits = { summary: 'Our own words.', examples: ['Forklift repair'] };
  assert.deepEqual(C.whoFits(own, sample), { fromSample: false, summary: 'Our own words.', examples: ['Forklift repair'] });
  const old = group('service-provider-tier-3');
  delete old.whoFits;
  assert.equal(C.whoFits(old, sample).fromSample, true, 'a saved version with no text uses the sample and says so');
  assert.match(C.whoFits(old, sample).summary, /hot work/);
  assert.equal(C.whoFits(group('motor-carrier'), sample), null, 'groups without tiers have none');
  assert.equal(C.TIER_RULES.length, 2);
});
