import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const V = require('../../src/js/vendor.js');

/* Made-up people and vendors only. */
const jane = { name: 'Jane Doe', title: 'Office Manager' };
const john = { name: 'John Doe', title: 'Vice President of Operations' };
const bob = { name: 'Bob Smith', title: 'Regional Manager' };
const base = [
  { type: 'invited', at: '2026-12-01T10:00:00.000Z', vendorId: 'V-0005', vendorName: 'Sample Electric Co', vendorType: 'service-provider', by: jane, formId: 'V-0005-aa', passphrase: 'ABCD-EFGH-JKLM' },
  { type: 'submission-imported', at: '2026-12-03T10:00:00.000Z', vendorId: 'V-0005', by: jane, filesMatched: 2, summary: { legalName: 'Sample Electric Co' } },
  { type: 'review-started', at: '2026-12-04T10:00:00.000Z', vendorId: 'V-0005', by: jane }
];
const coi = { type: 'coi-checked', at: '2026-12-04T11:00:00.000Z', groupId: 'service-provider-tier-3', requirementsVersion: 2,
  result: { overall: 'fail',
    lines: [{ id: 'cgl', label: 'General liability', result: 'fail', reasons: ['General aggregate: $3M is under the $4M minimum.'] },
      { id: 'auto', label: 'Auto', result: 'pass', reasons: [] },
      { id: 'cyber', label: 'Cyber', result: 'below-target', reasons: ['Each claim: $1M is under the $5M target.'] }],
    conditions: [{ id: 'waiver-of-subrogation', label: 'Waiver of subrogation', result: 'pass', reason: '' }] },
  nameMatch: { result: 'match', ok: true, text: 'Matches.' } };
const summary = (events) => V.summarize(events);
const list = (s, c, gaps) => V.reviewChecklist({ summary: s, coi: c, insuranceAsked: true, gaps: gaps || [] });

test('the checklist sorts fails, below-target items and things to look at', () => {
  const l = list(summary(base), coi, [{ id: 'tax-form', text: 'No signed W-9 attached.' }, { id: 'bank-callback', text: 'Bank change not called back yet.' }]);
  assert.deepEqual(l.fails.map(i => i.id), ['coi:cgl']);
  assert.deepEqual(l.below.map(i => i.id), ['coi:cyber']);
  assert.deepEqual(l.checks.map(i => i.id.split(':')[0]), ['scope-of-work', 'gap'], 'bank gaps block instead of sitting on the list');
  assert.match(l.checks[0].text, /scope of work or rate sheet/);
  assert.deepEqual(l.blockers, []);
  assert.equal(list(summary(base), null).fails[0].id, 'coi-not-checked');
  assert.deepEqual(list(summary(base.slice(0, 2)), coi).blockers, ['Start the review first.']);
  const nm = Object.assign({}, coi, { nameMatch: { ok: false, text: 'Named insured is a different company type.' } });
  assert.ok(list(summary(base), nm).fails.some(i => i.id === 'coi-name'));
});

test('a decision is checked before it saves', () => {
  const l = list(summary(base), coi, [{ id: 'tax-form', text: 'No signed W-9 attached.' }]);
  const chk = Object.fromEntries(l.checks.map(c => [c.id, true]));
  const today = '2026-12-22';
  assert.deepEqual(V.checkDecision(l, {}, { today }), ['Pick a decision.']);
  assert.deepEqual(V.checkDecision(l, { decision: 'needs-info', needs: ' ' }), ['Say what the vendor needs to send.']);
  assert.deepEqual(V.checkDecision(l, { decision: 'needs-info', needs: 'A new COI.' }), []);
  assert.deepEqual(V.checkDecision(l, { decision: 'not-approved' }), ['Give the reason it is not approved.']);
  const approve = V.checkDecision(l, { decision: 'approve', checked: chk, business: { 'coi:cyber': 'Office work only.' }, signoff: Object.assign({ role: 'approver', confirmed: true }, john) }, { today });
  assert.ok(approve.some(p => /Approve with exception or Not approved/.test(p)));
  const ex = { decision: 'approve-exception', checked: chk, exception: { reason: 'Only electrician available.', endsOn: '2027-02-20' },
    business: { 'coi:cyber': 'Office work only.' }, signoff: Object.assign({ role: 'approver', confirmed: true }, john) };
  assert.deepEqual(V.checkDecision(l, ex, { today }), []);
  assert.ok(V.checkDecision(l, Object.assign({}, ex, { checked: {} }), { today }).some(p => /Check each item/.test(p)));
  assert.ok(V.checkDecision(l, Object.assign({}, ex, { exception: { reason: 'x', endsOn: today } }), { today }).some(p => /end after today/.test(p)));
  assert.ok(V.checkDecision(l, Object.assign({}, ex, { business: {} }), { today }).some(p => /business decision/.test(p)));
  /* No additional approvers: only an approver signs. With approvers set, the reviewer recommends and it goes up. */
  const asReviewer = Object.assign({}, ex, { signoff: Object.assign({ role: 'reviewer', confirmed: true }, jane) });
  assert.ok(V.checkDecision(l, asReviewer, { today }).some(p => /An approver signs/.test(p)));
  assert.deepEqual(V.checkDecision(l, asReviewer, { today, route: [{ title: 'Vice President of Operations' }] }), []);
  assert.ok(V.checkDecision(l, Object.assign({}, asReviewer, { signoff: Object.assign({}, asReviewer.signoff, { confirmed: false }) }), { today, route: [{ title: 'VP' }] }).some(p => /box to sign/.test(p)));
});

test('a bank change waiting on approval blocks approving, not saying no', () => {
  const flagged = base.concat([{ type: 'submission-imported', at: '2026-12-05T10:00:00.000Z', vendorId: 'V-0005', by: jane, filesMatched: 2, summary: {}, bankChanged: true, bankFrom: {}, bankTo: {} },
    { type: 'review-started', at: '2026-12-05T11:00:00.000Z', vendorId: 'V-0005', by: jane }]);
  const l = list(summary(flagged), coi);
  assert.equal(l.blockers.length, 1);
  assert.deepEqual(V.checkDecision(l, { decision: 'approve-exception' }), l.blockers);
  assert.deepEqual(V.checkDecision(l, { decision: 'not-approved', reason: 'No.' }), []);
});

test('route: exceptions and business decisions go to the additional approvers, in order', () => {
  const l = list(summary(base), coi);
  const settings = { approvals: { exceptionApprovers: 1, tier3SecondSignoff: false, approvers: [{ title: 'Regional Manager' }, { title: 'Vice President of Operations', name: 'John Doe' }, { title: ' ' }] } };
  assert.deepEqual(V.routeFor(settings, l, 'approve-exception'), [{ title: 'Regional Manager', name: '' }, { title: 'Vice President of Operations', name: 'John Doe' }]);
  assert.deepEqual(V.routeFor(settings, l, 'not-approved'), []);
  assert.deepEqual(V.routeFor(settings, l, 'needs-info'), []);
  const clean = V.reviewChecklist({ summary: summary(base), coi: null, insuranceAsked: false, gaps: [] });
  assert.deepEqual(V.routeFor(settings, clean, 'approve'), [], 'a plain approval goes nowhere');
  assert.deepEqual(V.routeFor({ approvals: { exceptionApprovers: 1, tier3SecondSignoff: false } }, l, 'approve-exception'), [], 'older settings files have no approvers');
});

test('each additional approver signs in turn; the last one has the final say', () => {
  const route = [{ title: 'Regional Manager' }, { title: 'Vice President of Operations', name: 'John Doe' }];
  const made = { type: 'decision-made', at: '2026-12-06T10:00:00.000Z', vendorId: 'V-0005', by: jane, decision: 'approve-exception',
    exception: { items: [], reason: 'Only electrician available.', endsOn: '2027-02-20' }, signoff: Object.assign({ role: 'reviewer', at: '2026-12-06T10:00:00.000Z' }, jane), route };
  let s = summary(base.concat([made]));
  assert.equal(s.status, 'in-review');
  assert.equal(s.decision.waiting.title, 'Regional Manager');
  assert.equal(V.canSignStep(s, Object.assign({ role: 'reviewer' }, bob)).ok, false);
  assert.match(V.canSignStep(s, Object.assign({ role: 'approver' }, jane)).reason, /hasn't signed/);
  assert.ok(V.canSignStep(s, Object.assign({ role: 'approver' }, bob)).ok);

  const step0 = { type: 'approval-signed', at: '2026-12-07T10:00:00.000Z', vendorId: 'V-0005', by: bob, step: 0, title: 'Regional Manager', approve: true };
  s = summary(base.concat([made, step0]));
  assert.equal(s.status, 'in-review');
  assert.equal(s.decision.waiting.title, 'Vice President of Operations');
  assert.match(V.canSignStep(s, Object.assign({ role: 'approver' }, bob)).reason, /This step is for John Doe/);
  assert.ok(V.canSignStep(s, Object.assign({ role: 'approver' }, john)).ok);

  const dup = Object.assign({}, step0, { at: '2026-12-07T11:00:00.000Z' });
  assert.equal(summary(base.concat([made, step0, dup])).decision.signed.length, 1, 'a step signed twice counts once');

  const step1 = { type: 'approval-signed', at: '2026-12-08T10:00:00.000Z', vendorId: 'V-0005', by: john, step: 1, title: 'Vice President of Operations', approve: true };
  s = summary(base.concat([made, step0, step1]));
  assert.equal(s.status, 'approved-exception');
  assert.equal(V.folderFor(s.status), '4 Complete');
  assert.equal(s.decision.waiting, null);
  assert.equal(s.decision.endsOn, '2027-02-20');
  assert.match(s.history.find(x => x.type === 'decision-made').text, /Sent to Regional Manager, then Vice President of Operations/);

  const no = Object.assign({}, step1, { approve: false, note: 'Get the higher limits first.' });
  s = summary(base.concat([made, step0, no]));
  assert.equal(s.status, 'not-approved');
  assert.equal(s.decision.declined.note, 'Get the higher limits first.');
  assert.match(s.history.pop().text, /Not approved by Vice President of Operations/);
});

test('with no route the decision sets the status at once', () => {
  const at = '2026-12-06T10:00:00.000Z';
  const st = d => summary(base.concat([Object.assign({ type: 'decision-made', at, vendorId: 'V-0005', by: john }, d)])).status;
  assert.equal(st({ decision: 'approve' }), 'approved');
  assert.equal(st({ decision: 'approve-exception', exception: { endsOn: '2027-01-01' } }), 'approved-exception');
  assert.equal(st({ decision: 'not-approved', reason: 'No.' }), 'not-approved');
  assert.equal(st({ decision: 'needs-info', needs: 'A COI.' }), 'needs-info');
  assert.equal(V.folderFor('needs-info'), '2 In Progress');
  const again = base.concat([{ type: 'decision-made', at, vendorId: 'V-0005', by: john, decision: 'needs-info', needs: 'A COI.' },
    { type: 'review-started', at: '2026-12-07T10:00:00.000Z', vendorId: 'V-0005', by: jane }]);
  assert.equal(summary(again).status, 'in-review', 'Review again picks it back up');
});

test('new information withdraws a decision that still waits on an approver', () => {
  const sent = { type: 'decision-made', at: '2026-12-05T10:00:00.000Z', vendorId: 'V-0005', by: jane, decision: 'approve-exception',
    exception: { items: [], reason: 'Only electrician available.', endsOn: '2027-02-20' }, route: [{ title: 'Vice President of Operations' }] };
  const signed = { type: 'approval-signed', at: '2026-12-07T10:00:00.000Z', vendorId: 'V-0005', by: Object.assign({ role: 'approver' }, john), step: 0, title: 'Vice President of Operations', approve: true };
  const resent = Object.assign({}, base[1], { at: '2026-12-06T10:00:00.000Z', bankChanged: true, bankFrom: { bankName: 'Sample Bank', last4: '5521' }, bankTo: { bankName: 'Other Sample Bank', last4: '9999' } });
  const s = summary(base.concat(sent, resent));
  assert.equal(s.status, 'submitted');
  assert.equal(s.decision.waiting, null);
  assert.deepEqual(s.decision.withdrawn, { at: resent.at, why: 'a new submission came in' });
  assert.equal(V.canSignStep(s, Object.assign({ role: 'approver' }, john)).ok, false);
  const late = summary(base.concat(sent, resent, signed));
  assert.equal(late.status, 'submitted', 'a signature on the withdrawn decision does not approve the vendor');
  assert.equal(late.bank.approved, null);
  const recheck = summary(base.concat(sent, Object.assign({}, coi, { at: '2026-12-06T10:00:00.000Z' }), signed));
  assert.equal(recheck.status, 'in-review');
  assert.equal(recheck.decision.withdrawn.why, 'the COI was checked again');
  assert.equal(summary(base.concat(sent, signed)).status, 'approved-exception', 'nothing new: the approval stands');
  assert.equal(summary(base.concat(sent, signed, Object.assign({}, resent, { at: '2026-12-08T10:00:00.000Z', keepStatus: true }))).decision.withdrawn, null, 'a finished decision stays on record');
});
