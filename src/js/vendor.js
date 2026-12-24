/* Vendor Intake vendor logic: pure functions, no DOM, no files.
   Statuses and folders, the event log, the vendor form's checks,
   submission comparison, bank change controls, locks and sync conflict names.
   Runs in the browser (window.VIVendor) and in Node tests (require). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.VIVendor = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const TYPE_LABEL = { 'service-provider': 'Service provider', 'motor-carrier': 'Motor carrier', 'broker-forwarder': 'Broker or forwarder' };

  /* ---------- statuses and the four folders (brief 9b) ---------- */
  const STATUS_LABEL = {
    invited: 'Invited', submitted: 'Submitted', 'in-review': 'In review', 'needs-info': 'Needs info',
    'not-approved': 'Not approved', approved: 'Approved', 'approved-exception': 'Approved with exception', inactive: 'Inactive'
  };
  const STATUS_FOLDER = {
    invited: '1 New', submitted: '1 New', 'in-review': '2 In Progress', 'needs-info': '2 In Progress',
    'not-approved': '3 Failed', approved: '4 Complete', 'approved-exception': '4 Complete', inactive: '4 Complete'
  };
  const STATUS_CHIP = { invited: '', submitted: 'br', 'in-review': 'br', 'needs-info': 'warn', 'not-approved': 'bad', approved: 'ok', 'approved-exception': 'ok', inactive: '' };
  function folderFor(status) {
    const f = STATUS_FOLDER[status];
    if (!f) throw new Error('Unknown status: ' + status);
    return f;
  }

  /* Events that change status. Others (bank callbacks, notes) leave it alone. */
  const EVENT_STATUS = { invited: 'invited', 'submission-imported': 'submitted', 'review-started': 'in-review' };

  /* ---------- ids ---------- */
  function formatId(n) { return 'V-' + String(n).padStart(4, '0'); }
  function parseId(text) { const m = /^V-(\d{4,})\b/.exec(String(text || '')); return m ? Number(m[1]) : null; }
  function nextId(names) {
    let max = 0;
    for (const n of names) { const v = parseId(n); if (v != null && v > max) max = v; }
    return formatId(max + 1);
  }

  /* Folder and file names that work on Windows, macOS, OneDrive and Google Drive. */
  function safeName(text, max) {
    const t = String(text || '').normalize('NFKC')
      .replace(/[\u0000-\u001f<>:"/\\|?*\u007f]/g, ' ')
      .replace(/\s+/g, ' ').trim().replace(/^\.+/, '').replace(/[. ]+$/, '');
    return (t || 'Unnamed').slice(0, max || 60).trim();
  }
  function vendorFolderName(id, name) { return id + ' ' + safeName(name, 50); }
  function stamp(iso) { return String(iso).replace(/:/g, '-').replace(/\.\d+Z$/, 'Z'); }

  /* ---------- event log -> vendor summary (vendor.json) ---------- */
  function sortEvents(events) {
    return events.slice().sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  }
  function summarize(events) {
    const ev = sortEvents(events);
    if (!ev.length || ev[0].type !== 'invited') throw new Error('A vendor log must start with the invite.');
    const first = ev[0];
    const s = {
      schemaVersion: '1.0', kind: 'vendor-intake/vendor', id: first.vendorId, name: first.vendorName,
      type: first.vendorType, email: first.vendorEmail || '', status: 'invited',
      invitedAt: first.at, invitedBy: first.by, lastInviteAt: first.at, requirementsGroup: first.requirementsGroup || null, submissions: [], latest: null,
      bank: { flagged: false, callbacks: [], approved: null }, coi: null, decision: null, acknowledged: [], history: []
    };
    for (const e of ev) {
      if (EVENT_STATUS[e.type] && !e.keepStatus) s.status = EVENT_STATUS[e.type];
      if (e.type === 'decision-made') {
        const route = (e.route || []).map(r => ({ title: r.title, name: r.name || '' }));
        s.status = route.length ? 'in-review' : DECISION_STATUS[e.decision];
        s.decision = { at: e.at, by: e.by, decision: e.decision, route, signed: [], declined: null, withdrawn: null,
          waiting: route.length ? route[0] : null, endsOn: (e.exception && e.exception.endsOn) || null, needs: e.needs || null };
      }
      if (e.type === 'approval-signed' && s.decision && s.decision.waiting && e.step === s.decision.signed.length) {
        const d = s.decision, signed = d.signed.concat([{ step: e.step, title: e.title, by: e.by, at: e.at, approve: !!e.approve, note: e.note || '' }]);
        if (!e.approve) { s.status = 'not-approved'; s.decision = Object.assign({}, d, { signed, waiting: null, declined: { by: e.by, title: e.title, at: e.at, note: e.note || '' } }); }
        else {
          const waiting = d.route[signed.length] || null;
          s.status = waiting ? 'in-review' : DECISION_STATUS[d.decision];
          s.decision = Object.assign({}, d, { signed, waiting });
        }
      }
      /* New information while a decision waits on an approver: the decision was made without it, so it no longer counts. */
      if ((e.type === 'submission-imported' || e.type === 'coi-checked') && s.decision && s.decision.waiting)
        s.decision = Object.assign({}, s.decision, { waiting: null, withdrawn: { at: e.at, why: e.type === 'coi-checked' ? 'the COI was checked again' : 'a new submission came in' } });
      /* The record follows the form the vendor now has: a new form that asks for no insurance clears the tier.
         A new-form record from before the tier was written down says nothing, so the earlier tier stands. */
      if (e.type === 'form-reissued') { s.lastInviteAt = e.at; if ('requirementsGroup' in e) s.requirementsGroup = e.requirementsGroup || null; }
      if (e.type === 'submission-imported') {
        s.submissions.push({ at: e.at, file: e.file, checkCode: e.checkCode, received: e.received || null });
        s.latest = e.summary || null;
        s.acknowledged = (e.summary && e.summary.agreements) || [];
        if (e.bankChanged) s.bank = { flagged: true, callbacks: [], approved: null, from: e.bankFrom, to: e.bankTo, flaggedAt: e.at };
      }
      if (e.type === 'bank-callback-logged') s.bank.callbacks.push({ at: e.at, by: e.by, number: e.number, numberSource: e.numberSource, outcome: e.outcome });
      if (e.type === 'bank-change-approved') s.bank.approved = { at: e.at, by: e.by };
      if (e.type === 'coi-checked') s.coi = { at: e.at, by: e.by, groupId: e.groupId, requirementsVersion: e.requirementsVersion,
        insuredName: e.coi && e.coi.insuredName, overall: e.result && e.result.overall, nameMatch: e.nameMatch && e.nameMatch.result };
      s.history.push({ at: e.at, type: e.type, by: e.by ? e.by.name : '', text: e.text || describe(e) });
    }
    s.updatedAt = ev[ev.length - 1].at;
    return s;
  }
  function describe(e) {
    switch (e.type) {
      case 'invited': return 'Invited. Vendor form made.';
      case 'form-reissued': return 'New vendor form made.';
      case 'submission-imported': return 'Submission imported. ' + (e.filesMatched || 0) + ' file check codes matched.' + (e.bankChanged ? ' Payment details changed: call back before paying.' : '');
      case 'review-started': return 'Review started.';
      case 'status-fixed': return 'Folder fixed: moved from ' + e.from + ' to ' + e.to + '.';
      case 'bank-callback-logged': return 'Bank change callback on ' + e.number + ' (' + e.numberSource + '): ' + e.outcome + '.';
      case 'bank-change-approved': return 'Bank change approved by a second person.';
      case 'coi-checked': return 'COI checked against ' + (e.groupLabel || e.groupId) + ' (requirements version ' + e.requirementsVersion + '): ' +
        ({ pass: 'meets requirements', 'below-target': 'below target, needs a business decision', fail: 'does not meet requirements', 'needs-info': 'needs info' }[e.result && e.result.overall] || 'checked') +
        '.' + (e.nameMatch && !e.nameMatch.ok ? ' Named insured doesn\'t match the W-9.' : '');
      case 'decision-made': return describeDecision(e);
      case 'approval-signed': return (e.approve ? 'Approved' : 'Not approved') + ' by ' + (e.title || 'additional approver') + ' (approver ' + (e.step + 1) + ').' + (e.note ? ' ' + e.note : '');
      default: return e.type;
    }
  }

  /* ---------- decisions (build step 3) ---------- */
  const DECISION_LABEL = { approve: 'Approve', 'approve-exception': 'Approve with exception', 'not-approved': 'Not approved', 'needs-info': 'Ask for more info' };
  const DECISION_STATUS = { approve: 'approved', 'approve-exception': 'approved-exception', 'not-approved': 'not-approved', 'needs-info': 'needs-info' };
  function describeDecision(e) {
    const who = e.signoff ? ' Signed by ' + e.signoff.name + ', ' + e.signoff.title + '.' : '';
    if (e.decision === 'needs-info') return 'Asked the vendor for more info: ' + (e.needs || '') + '.';
    if (e.decision === 'not-approved') return 'Not approved: ' + (e.reason || '') + '.';
    const sent = (e.route || []).length ? ' Sent to ' + e.route.map(r => r.title).join(', then ') + '.' : '';
    if (e.decision === 'approve-exception') return 'Approved with exception: ' +
      ((e.exception && e.exception.reason) || '') + (e.exception && e.exception.endsOn ? ' Exception ends ' + e.exception.endsOn + '.' : '') + who + sent;
    return 'Approved.' + ((e.business || []).length ? ' Business decision on ' + e.business.length + ' item' + (e.business.length > 1 ? 's' : '') + '.' : '') + who + sent;
  }

  /* The review checklist: what the COI check and the What's missing rules found, sorted into
     what needs an exception, what needs a business decision and what the reviewer has to look at.
     coi: the last coi-checked event, or null. insuranceAsked: this vendor needs a certificate check (see coiNeeded in coi.js). */
  function reviewChecklist(input) {
    const s = input.summary, coi = input.coi || null, items = [];
    const add = (id, text, kind) => items.push({ id, text, kind });
    if (input.insuranceAsked) {
      if (!coi) add('coi-not-checked', 'COI not checked yet.', 'fail');
      else {
        for (const l of (coi.result && coi.result.lines) || []) {
          if (l.result === 'fail') add('coi:' + l.id, l.label + ': ' + (l.reasons || []).join(' '), 'fail');
          else if (l.result === 'needs-info') add('coi:' + l.id, l.label + ': ' + (l.reasons || []).join(' '), 'fail');
          else if (l.result === 'below-target') add('coi:' + l.id, l.label + ': ' + (l.reasons || []).join(' '), 'below');
        }
        for (const c of (coi.result && coi.result.conditions) || []) {
          if (c.result === 'fail' || c.result === 'needs-info') add('coi:' + c.id, c.label + ': ' + (c.reason || ''), 'fail');
          else if (c.result === 'below-target') add('coi:' + c.id, c.label + ': ' + (c.reason || ''), 'below');
        }
        if (coi.nameMatch && !coi.nameMatch.ok) add('coi-name', coi.nameMatch.text || 'Named insured doesn\'t match the W-9.', 'fail');
      }
    }
    /* The work itself decides which tier fits: the reviewer reads what the vendor will do and what it charges. */
    add('scope-of-work', 'Read the scope of work or rate sheet. Does the work fit the tier and limits this vendor was checked against?', 'check');
    for (const g of input.gaps || []) {
      if (g.id === 'bank-callback' || g.id === 'bank-approval') continue;   /* bank changes block approval below */
      add('gap:' + g.id + ':' + items.length, g.text, 'check');
    }
    const blockers = [];
    if (s.bank && s.bank.flagged && !s.bank.approved) blockers.push('Finish the bank change callback and second-person approval first.');
    if (s.status !== 'in-review') blockers.push('Start the review first.');
    return { items, blockers,
      fails: items.filter(i => i.kind === 'fail'), below: items.filter(i => i.kind === 'below'), checks: items.filter(i => i.kind === 'check') };
  }

  /* Checks one decision before it is saved. Returns a list of problems (empty when it can be saved).
     d: { decision, reason, needs, checked: {itemId: true}, exception: {reason, conditions, endsOn},
          business: {itemId: reason}, signoff: {name, title, role, confirmed} } */
  function checkDecision(list, d, opts) {
    const e = [], o = opts || {};
    if (!DECISION_LABEL[d.decision]) return ['Pick a decision.'];
    if (d.decision === 'needs-info') { if (!String(d.needs || '').trim()) e.push('Say what the vendor needs to send.'); return e; }
    if (list.blockers.length && d.decision !== 'not-approved') return list.blockers.slice();
    if (d.decision === 'not-approved') { if (!String(d.reason || '').trim()) e.push('Give the reason it is not approved.'); return e; }
    for (const c of list.checks) if (!(d.checked || {})[c.id]) e.push('Check each item on the list: ' + c.text);
    if (d.decision === 'approve' && list.fails.length) e.push('Some items do not meet the requirements. Pick Approve with exception or Not approved.');
    if (d.decision === 'approve-exception') {
      if (!list.fails.length) e.push('Nothing fails, so there is no exception. Pick Approve.');
      const x = d.exception || {};
      if (!String(x.reason || '').trim()) e.push('Give the reason for the exception.');
      if (!x.endsOn || !/^\d{4}-\d{2}-\d{2}$/.test(x.endsOn)) e.push('Pick the date the exception ends.');
      else if (o.today && x.endsOn <= o.today) e.push('The exception has to end after today.');
    }
    for (const b of list.below) if (!String((d.business || {})[b.id] || '').trim()) e.push('Give a reason for the business decision: ' + b.text);
    if (needsSignoff(list, d.decision)) {
      const sg = d.signoff || {};
      const route = o.route || [];
      if (!route.length && sg.role !== 'approver') e.push('An approver signs exceptions and business decisions. Switch to an approver in Settings, or add additional approvers there.');
      else if (!String(sg.name || '').trim() || !String(sg.title || '').trim()) e.push('Add your name and title in Settings first.');
      else if (!sg.confirmed) e.push('Check the box to sign.');
    }
    return e;
  }
  /* Exceptions and business decisions need a sign-off. Plain approvals, no and ask for more info don't. */
  function needsSignoff(list, decision) {
    return decision === 'approve-exception' || (decision === 'approve' && list.below.length > 0);
  }
  /* Who it goes to: the company's additional approvers from Settings, in order. The last one has the final say.
     A copy goes on the decision, so a later change in Settings doesn't move a decision already sent. */
  function routeFor(settings, list, decision) {
    if (!needsSignoff(list, decision)) return [];
    const a = (settings && settings.approvals && settings.approvals.approvers) || [];
    return a.filter(x => String(x.title || '').trim()).map(x => ({ title: x.title.trim(), name: String(x.name || '').trim() }));
  }
  function canSignStep(summary, person) {
    const d = summary.decision;
    if (!d || !d.waiting) return { ok: false, reason: 'Nothing waits on an approver.' };
    if (!person || person.role !== 'approver') return { ok: false, reason: 'Switch to Approver in Settings to sign this.' };
    if (!String(person.name || '').trim()) return { ok: false, reason: 'Add your name and title in Settings first.' };
    if (d.waiting.name && !samePerson(d.waiting.name, person.name)) return { ok: false, reason: 'This step is for ' + d.waiting.name + ', ' + d.waiting.title + '.' };
    if (samePerson(d.by && d.by.name, person.name) || d.signed.some(x => samePerson(x.by && x.by.name, person.name)))
      return { ok: false, reason: 'Each approver has to be someone who hasn\'t signed this decision yet.' };
    return { ok: true };
  }

  /* ---------- invite aging (review fix 5) ---------- */
  const STALE_DAYS = 30;
  function daysBetween(fromIso, now) { return Math.floor(((now ? new Date(now) : new Date()) - new Date(fromIso)) / 86400000); }
  function inviteAge(summary, now) {
    const days = daysBetween(summary.lastInviteAt || summary.invitedAt, now);
    return { days, stale: summary.status === 'invited' && days >= STALE_DAYS };
  }

  /* ---------- what's missing: fixed rules, no AI, the reviewer decides ---------- */
  /* Each gap says exactly what is missing. Insurance: a missing COI and the vendor's own notes show here; limits are not checked yet. */
  function norm(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(); }
  function findGaps(input) {
    const s = input.summary, sub = input.submission || null, out = [];
    const add = (id, text) => out.push({ id, text });
    if (s.status === 'invited') {
      const age = inviteAge(s, input.now || new Date());
      add('no-submission', 'No submission yet.' + (age.stale ? ' The form is ' + age.days + ' days old.' : ''));
      return out;
    }
    if (s.bank && s.bank.flagged && !s.bank.approved) {
      if (!s.bank.callbacks.length) add('bank-callback', 'Bank change not called back yet.');
      else add('bank-approval', 'Bank change needs a second person to approve it.');
    }
    const agreed = new Set((s.acknowledged || []).map(a => a.id));
    for (const a of input.agreements || []) if (!agreed.has(a.id)) add('agreement-missing', 'Has not agreed to ' + a.name + '.');
    for (const r of agreementsToReack(s.acknowledged || [], input.agreements || [])) add('agreement-old', 'Agreed to an older version of ' + r.name + ' (v' + r.agreed + ', now v' + r.current + ').');
    for (const c of input.checks || []) if (!c.ok) add(c.id === 'form' ? 'form-changed' : 'agreement-changed', c.text);
    if (!sub) return out;   /* older records without a saved submission.json: only the checks above apply */
    const b = sub.business || {}, t = sub.tax || {}, sig = sub.signature || {}, c = sub.contacts || {};
    if (!t.foreign && t.nameOnReturn && b.legalName && norm(t.nameOnReturn) !== norm(b.legalName))
      add('w9-name', 'W-9 name "' + t.nameOnReturn + '" does not match the legal name "' + b.legalName + '".');
    if (t.foreign) add('foreign', 'Foreign business: sent a W-8BEN-E instead of a W-9. Check it.');
    if (!(sub.documents || []).some(d => d.role === (t.foreign ? 'w8' : 'w9'))) add('tax-form', 'No signed ' + (t.foreign ? 'W-8BEN-E' : 'W-9') + ' attached.');
    if (sig.paper) add('paper-signature', (sub.documents || []).some(d => d.role === 'signed')
      ? 'Signed on paper. Check the signed page is readable.' : 'Signed on paper, but no signed page is attached.');
    if (!b.remitSame && b.remitAddress && norm(b.remitAddress) !== norm(b.physicalAddress)) add('remit-address', 'Payments go to a different address than the business address.');
    if (c.emergency && c.primary && c.emergency.phone && norm(c.emergency.phone) === norm(c.primary.phone))
      add('emergency-phone', '24-hour emergency number is the same as the main number.');
    const ins = sub.insurance;
    if (ins && (ins.asked || []).length) {
      if (!(sub.documents || []).some(d => d.role === 'coi')) add('coi-missing', 'No certificate of insurance attached.');
      for (const n of ins.notes || []) {
        const proof = (sub.documents || []).some(d => d.role === 'proof-' + n.line);
        add('insurance-note', n.label + ': different from what you asked for. Vendor says ' + (NOTE_SHORT[n.reason] || 'other reason') +
          (n.explain ? ': "' + String(n.explain).trim() + '"' : '') + '.' + (proof ? ' Proof attached.' : '') + ' Your call.');
      }
    }
    return out;
  }

  /* ---------- import checks against the company's own records ----------
     sentConfigSha: the settings hash recorded when the form was sent (null for older invites).
     ownAgreement(id, version): the company's own copy's SHA-256 for that version, or null.
     A vendor who edits the form's text gets caught here. Someone who also rewrites the form's
     code could hide it, so the company's own copy of each agreement is always the one that counts. */
  function formChecks(input) {
    const sub = input.sub || {}, out = [];
    if (input.sentConfigSha) {
      const same = sub.configSha256 === input.sentConfigSha;
      out.push({ id: 'form', ok: same, text: same ? 'This is the form you sent, unchanged.'
        : 'This form was changed after you sent it. Its answers are kept, but check them against your own requirements and agreements.' });
    }
    for (const a of sub.agreements || []) {
      const own = input.ownAgreement ? input.ownAgreement(a.id, a.version) : null;
      if (!own) { out.push({ id: 'agreement:' + a.id, ok: false, text: a.name + ': you have no version ' + a.version + ' on file. Treat it as not agreed.' }); continue; }
      const ok = a.sha256 === own && a.shownSha256 === own;
      out.push({ id: 'agreement:' + a.id, ok, text: ok ? a.name + ': the text they agreed to matches your version ' + a.version + '.'
        : a.name + ": the text they saw doesn't match your version " + a.version + '. Treat it as not agreed until they agree to your copy.' });
    }
    return out;
  }

  /* ---------- tax id format check (offline, no IRS matching) ---------- */
  const EIN_PREFIXES = new Set(('01 02 03 04 05 06 10 11 12 13 14 15 16 20 21 22 23 24 25 26 27 30 31 32 33 34 35 36 37 38 39 ' +
    '40 41 42 43 44 45 46 47 48 50 51 52 53 54 55 56 57 58 59 60 61 62 63 64 65 66 67 68 71 72 73 74 75 76 77 80 81 82 83 84 85 86 87 88 ' +
    '90 91 92 93 94 95 98 99').split(' '));
  function digitsOnly(t) { return String(t || '').replace(/\D/g, ''); }
  function checkTin(kind, value) {
    const d = digitsOnly(value);
    if (!d) return { ok: false, problem: 'Enter your tax ID number.' };
    if (d.length !== 9) return { ok: false, problem: 'A tax ID number has 9 digits.' };
    if (/^(\d)\1{8}$/.test(d)) return { ok: false, problem: 'That number is not a valid tax ID.' };
    if (kind === 'ssn') {
      const area = d.slice(0, 3), group = d.slice(3, 5), serial = d.slice(5);
      if (area === '000' || area === '666' || area[0] === '9' || group === '00' || serial === '0000')
        return { ok: false, problem: 'That is not a valid Social Security number format.' };
    } else if (kind === 'ein') {
      if (!EIN_PREFIXES.has(d.slice(0, 2))) return { ok: true, last4: d.slice(5), warning: 'The first two digits are unusual for an EIN. Check it against your W-9.' };
    } else return { ok: false, problem: 'Pick SSN or EIN.' };
    return { ok: true, last4: d.slice(5) };
  }

  /* ---------- vendor form steps for build step 2 ---------- */
  const STEPS = ['welcome', 'business', 'contacts', 'tax', 'payment', 'agreements', 'sign', 'final', 'download'];
  /* Email services take about 20 to 25 MB, and email adds about a third on the way, so the file aims under 14 MB. */
  const EMAIL_SAFE_BYTES = 14 * 1024 * 1024;
  const STEP_LABEL = { welcome: 'Welcome', business: 'Your business', contacts: 'Contacts', tax: 'Tax (W-9)', payment: 'Payment', insurance: 'Insurance', agreements: 'Agreements', sign: 'Review and sign', final: 'Final copy', download: 'Download' };
  /* The Insurance step shows only when the company asked for insurance in this form. */
  function stepsFor(cfg) {
    if (!(cfg && cfg.insurance)) return STEPS.slice();
    const out = STEPS.slice();
    out.splice(out.indexOf('payment') + 1, 0, 'insurance');
    return out;
  }
  /* Each coverage the form asks for: always-required lines first, then if-applicable ones. */
  function insuranceLines(spec) {
    if (!spec) return [];
    return (spec.rows || []).map(r => ({ id: r.id, label: r.label, limits: r.limits || [], when: null }))
      .concat((spec.ifApplicable || []).map(r => ({ id: r.id, label: r.label, limits: r.limits || [], when: r.when || null })));
  }
  /* Why a vendor's coverage differs from the ask. The reviewer reads the note and decides. */
  const NOTE_REASON = {
    'not-required': 'Not required for my business (for example, no employees)',
    exempt: 'Exempt under state law',
    waived: 'The company already waived it',
    other: 'Other'
  };
  const NOTE_SHORT = { 'not-required': 'not required for their business', exempt: 'exempt under state law', waived: 'already waived by you', other: 'other reason' };
  const ENTITY = { 'sole-prop': 'Sole proprietor or single-member LLC', partnership: 'Partnership', 'c-corp': 'C corporation', 's-corp': 'S corporation', llc: 'LLC taxed as partnership or corporation', other: 'Other' };

  function contactRoles(type) {
    const roles = [
      { id: 'primary', label: 'Main contact', required: true },
      { id: 'ar', label: 'Accounts receivable', required: true },
      { id: 'banking', label: 'Person who can confirm banking details', required: true }
    ];
    if (type === 'service-provider' || type === 'motor-carrier') {
      roles.splice(2, 0, { id: 'safety', label: 'Safety contact', required: true }, { id: 'emergency', label: '24-hour emergency', required: true });
    }
    return roles;
  }

  const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  function phoneOk(p) { const d = digitsOnly(p); return d.length >= 10 && d.length <= 15; }
  function req(errors, data, key, message) { if (!String((data || {})[key] || '').trim()) errors.push({ field: key, message }); }

  /* Roles where a vendor may say the contact does not apply, with a reason. */
  const CONTACT_NA_ROLES = ['safety', 'emergency'];
  function contactNaAllowed(id) { return CONTACT_NA_ROLES.includes(id); }

  /* Follows "same as" links to the role that holds the name and phone.
     Returns { id, contact } for that role, or { problem } on a loop, a missing role or a role marked not applicable. */
  function resolveContact(roleId, contacts, roles) {
    const known = new Set((roles || []).map(r => r.id));
    const seen = new Set();
    let id = roleId;
    for (;;) {
      if (seen.has(id)) return { problem: 'loop' };
      seen.add(id);
      if (!known.has(id)) return { problem: 'missing' };
      const c = (contacts || {})[id] || {};
      if (c.na) return { problem: 'na', id };
      if (!c.sameAs || id === 'primary') return { id, contact: c };
      id = c.sameAs;
    }
  }

  /* Name, phone and email checks for one role. A "same as" role is fine when the role it points to is fine. */
  function ownContactErrors(r, c) {
    const e = [];
    if (!String(c.name || '').trim()) e.push({ field: 'c-' + r.id + '-name', message: r.label + ': enter a name.' });
    if (!phoneOk(c.phone)) e.push({ field: 'c-' + r.id + '-phone', message: r.label + ': enter a phone number with area code.' });
    if (c.email && !EMAIL.test(c.email)) e.push({ field: 'c-' + r.id + '-email', message: r.label + ': that email address does not look right.' });
    if (r.id === 'primary' && !EMAIL.test(c.email || '')) e.push({ field: 'c-primary-email', message: 'Main contact: enter an email address.' });
    return e;
  }
  function contactErrors(r, roles, contacts) {
    const c = contacts[r.id] || {};
    const who = r.id === 'primary' ? 'c-primary-name' : 'c-' + r.id + '-who';
    if (c.na) {
      if (!contactNaAllowed(r.id)) return [{ field: who, message: r.label + ': pick a person. Not applicable is only for safety and emergency contacts.' }];
      if (!String(c.naReason || '').trim()) return [{ field: 'c-' + r.id + '-na-reason', message: r.label + ': say why it does not apply.' }];
      return [];
    }
    if (c.sameAs && r.id !== 'primary') {
      const res = resolveContact(r.id, contacts, roles);
      const target = res.contact ? roles.find(x => x.id === res.id) : null;
      if (!target || ownContactErrors(target, res.contact).length) {
        const to = roles.find(x => x.id === c.sameAs);
        return [{ field: who, message: r.label + ': ' + (to && res.problem !== 'loop' ? to.label + ' is not finished. Fill it in, or pick Someone else.' : 'pick who this is, or pick Someone else.') }];
      }
      return [];
    }
    return ownContactErrors(r, c);
  }

  /* Contacts as they go in the submission file: "same as" roles carry the real name, phone and email,
     so reviewer code reads them as before. sameAs, na and naReason ride along. Values are never copied into form state. */
  function resolveContacts(contacts, type) {
    const roles = contactRoles(type);
    const out = {};
    for (const r of roles) {
      const c = (contacts || {})[r.id] || {};
      if (c.na && contactNaAllowed(r.id)) { out[r.id] = { na: true, naReason: String(c.naReason || '').trim() }; continue; }
      let src = c, sameAs = null;
      if (c.sameAs && r.id !== 'primary') {
        const res = resolveContact(r.id, contacts, roles);
        if (res.contact) { src = res.contact; sameAs = c.sameAs; }
      }
      const o = { name: src.name || '', phone: src.phone || '' };
      if (src.email) o.email = src.email;
      if (sameAs) o.sameAs = sameAs;
      out[r.id] = o;
    }
    return out;
  }

  /* Returns [{field, message}] for one step. Field ids match the form's input ids. */
  function checkStep(step, form, ctx) {
    const e = [];
    const type = (ctx && ctx.vendorType) || 'service-provider';
    if (step === 'business') {
      const b = form.business || {};
      req(e, b, 'legalName', 'Enter your legal name as it appears on your tax return.');
      req(e, b, 'entityType', 'Pick your business type.');
      req(e, b, 'physicalAddress', 'Enter your physical address.');
      if (!b.remitSame) req(e, b, 'remitAddress', 'Enter your remit-to address, or check that it is the same.');
      if (b.yearsInBusiness && !/^\d{1,3}$/.test(String(b.yearsInBusiness).trim())) e.push({ field: 'yearsInBusiness', message: 'Years in business is a whole number.' });
      if (b.employees && !/^\d{1,6}$/.test(String(b.employees).trim())) e.push({ field: 'employees', message: 'Employee count is a whole number.' });
      if (b.stateOfFormation && !/^[A-Za-z]{2}$/.test(String(b.stateOfFormation).trim())) e.push({ field: 'stateOfFormation', message: 'State is two letters, like CA.' });
    }
    if (step === 'contacts') {
      const roles = contactRoles(type);
      const contacts = form.contacts || {};
      for (const r of roles) e.push(...contactErrors(r, roles, contacts));
    }
    if (step === 'tax') {
      const t = form.tax || {};
      if (t.foreign) {
        if (!(ctx && ctx.files && ctx.files.w8)) e.push({ field: 'w8-file', message: 'Attach your signed W-8BEN-E.' });
      } else {
        req(e, t, 'nameOnReturn', 'Enter the name on your W-9, line 1.');
        req(e, t, 'classification', 'Pick your federal tax classification.');
        const tin = checkTin(t.tinType, ctx && ctx.tin);
        if (!tin.ok) e.push({ field: 'tin', message: tin.problem });
        if (!(ctx && ctx.files && ctx.files.w9)) e.push({ field: 'w9-file', message: 'Attach your signed W-9 (PDF or photo).' });
      }
    }
    if (step === 'payment') {
      const p = form.payment || {};
      req(e, p, 'method', 'Pick how you want to be paid.');
      if (p.method === 'ach' || p.method === 'wire') {
        req(e, p, 'bankName', 'Enter your bank name.');
        if (!/^\d{4}$/.test(String(p.last4 || ''))) e.push({ field: 'last4', message: 'Enter only the last 4 digits of the account number.' });
      }
    }
    if (step === 'insurance') {
      const ins = form.insurance || {};
      if (!(ctx && ctx.files && ctx.files.coi)) e.push({ field: 'coi-file', message: 'Attach your certificate of insurance (COI).' });
      for (const l of insuranceLines(ctx && ctx.insurance)) {
        const n = (ins.notes || {})[l.id];
        if (!n || !n.open) continue;
        if (!NOTE_REASON[n.reason]) e.push({ field: 'note-' + l.id + '-reason', message: l.label + ': pick why it is different.' });
        if (!String(n.explain || '').trim()) e.push({ field: 'note-' + l.id + '-explain', message: l.label + ': add a short note.' });
      }
    }
    if (step === 'agreements') {
      for (const a of (ctx && ctx.agreements) || []) {
        if (!(form.agreements || {})[a.id]) e.push({ field: 'ag-' + a.id, message: a.name + ': check that you have read and agree, or contact the company.' });
      }
    }
    if (step === 'sign') {
      const s = form.sign || {};
      req(e, s, 'name', 'Type your full name.');
      req(e, s, 'title', 'Type your title.');
      if (s.paper) {
        if (!(ctx && ctx.files && ctx.files.signed)) e.push({ field: 'signed-file', message: 'Attach a photo or scan of the signed page.' });
      } else {
        if (!s.consent) e.push({ field: 'consent', message: 'Agree to use electronic records and signatures, or sign on paper instead.' });
        if (!s.intent) e.push({ field: 'intent', message: 'Check that you intend your typed name to be your signature.' });
      }
    }
    return e;
  }

  /* ---------- skip a step for now, finish before download ---------- */
  const SKIPPABLE_STEPS = ['business', 'contacts', 'tax', 'payment', 'agreements'];
  function canSkip(step) { return SKIPPABLE_STEPS.includes(step); }
  /* Steps that still fail their checks, checked fresh every time. Saved skip notes are never trusted on their own. */
  function unfinishedSteps(form, ctx) {
    return stepsFor(ctx).filter(s => s !== 'welcome' && s !== 'download' && checkStep(s, form, ctx).length > 0);
  }

  /* What the reviewer app stores from a submission: no full tax id, no full bank number. */
  function submissionSummary(sub) {
    const b = sub.business || {}, p = sub.payment || {}, t = sub.tax || {};
    return {
      legalName: b.legalName || '', dba: b.dba || '', entityType: b.entityType || '', stateOfFormation: b.stateOfFormation || '',
      email: ((sub.contacts || {}).primary || {}).email || '', phone: ((sub.contacts || {}).primary || {}).phone || '',
      bankingPhone: ((sub.contacts || {}).banking || {}).phone || '',
      tinType: t.foreign ? 'foreign' : (t.tinType || ''), tinLast4: t.tinLast4 || '',
      paymentMethod: p.method || '', bankName: p.bankName || '', bankLast4: p.last4 || '',
      agreements: (sub.agreements || []).map(a => ({ id: a.id, name: a.name, version: a.version, sha256: a.sha256, agreedAt: a.agreedAt })),
      signedBy: (sub.signature || {}).name || '', signedAt: (sub.signature || {}).at || ''
    };
  }

  /* ---------- comparing a re-submission to the last one ---------- */
  const COMPARE = [
    ['Business', b => b.business && [b.business.legalName, b.business.dba, b.business.entityType, b.business.stateOfFormation, b.business.physicalAddress, b.business.mailingAddress, b.business.remitSame ? 'same' : b.business.remitAddress].join('|')],
    ['Contacts', b => JSON.stringify(b.contacts || {})],
    ['Tax', b => [b.tax && b.tax.tinType, b.tax && b.tax.tinLast4, b.tax && b.tax.classification, b.tax && b.tax.foreign].join('|')],
    ['Payment', b => [b.payment && b.payment.method, b.payment && b.payment.bankName, b.payment && b.payment.last4].join('|')],
    ['Agreements', b => (b.agreements || []).map(a => a.id + '@' + a.version + ':' + a.sha256).join('|')]
  ];
  function diffSubmissions(prev, next) {
    if (!prev) return COMPARE.map(([section]) => ({ section, change: 'new' }));
    return COMPARE.map(([section, key]) => ({ section, change: key(prev) === key(next) ? 'same' : 'changed' }));
  }
  function bankKey(p) { return p ? [String(p.bankName || '').trim().toLowerCase(), p.last4 || '', p.method || ''].join('|') : ''; }
  /* A change to remit-to or payment details, compared with the last submission (brief 7). */
  function bankChanged(prev, next) {
    if (!prev) return false;
    const remit = x => x.business ? (x.business.remitSame ? x.business.physicalAddress : x.business.remitAddress) : '';
    return bankKey(prev.payment) !== bankKey(next.payment) || String(remit(prev) || '').trim() !== String(remit(next) || '').trim();
  }

  /* ---------- bank change controls (review fix 7) ---------- */
  function samePerson(a, b) { return String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase(); }
  /* The number must come from the file, never from the new request. */
  function checkCallback(cb) {
    const e = [];
    if (!cb.by || !String(cb.by.name || '').trim()) e.push('Enter your name.');
    if (!phoneOk(cb.number)) e.push('Enter the number you called.');
    if (cb.numberSource !== 'on-file') e.push('Call back only on a number already on file, never one in the new submission.');
    if (!String(cb.outcome || '').trim()) e.push('Say what the vendor confirmed.');
    return e;
  }
  function canApproveBankChange(bank, approver) {
    if (!bank || !bank.flagged) return { ok: false, reason: 'No bank change to approve.' };
    if (bank.approved) return { ok: false, reason: 'Already approved.' };
    if (!bank.callbacks.length) return { ok: false, reason: 'Log the callback first.' };
    if (!approver || !String(approver.name || '').trim()) return { ok: false, reason: 'Enter your name.' };
    if (bank.callbacks.some(c => samePerson(c.by && c.by.name, approver.name)))
      return { ok: false, reason: 'A second person approves the change. The person who made the callback can\'t approve it.' };
    return { ok: true };
  }

  /* ---------- COI named insured vs the W-9 legal name and DBA ----------
     Spelling and punctuation don't count. The entity type does: Sample Freight LLC and
     Sample Freight Inc are two different companies on paper. */
  const SUFFIX = { company: 'co', co: 'co', corporation: 'corp', corp: 'corp', incorporated: 'inc', inc: 'inc',
    limited: 'ltd', ltd: 'ltd', llc: 'llc', llp: 'llp', lp: 'lp', pllc: 'pllc', pc: 'pc', pa: 'pa' };
  function nameParts(text) {
    let t = String(text || '').normalize('NFKC').toLowerCase().replace(/&/g, ' and ')
      .replace(/\b(l)\.?\s?(l)\.?\s?(c)\.?(?=\s|$|,)/g, 'llc').replace(/[.,'’"()]/g, ' ').replace(/[^a-z0-9 ]+/g, ' ')
      .replace(/\s+/g, ' ').trim().replace(/^the /, '');
    const words = t ? t.split(' ') : [];
    const suffix = [];
    while (words.length > 1 && SUFFIX[words[words.length - 1]]) suffix.unshift(SUFFIX[words.pop()]);
    return { base: words.join(' '), suffix: suffix.join(' ') };
  }
  /* "Sam Example dba Sample HVAC" names both the owner and the trade name. */
  function splitDba(text) {
    return String(text || '').split(/\s+(?:dba|d\/b\/a|d\.b\.a\.?|t\/a|aka|a\/k\/a)\s+/i).map(x => x.trim()).filter(Boolean);
  }
  function compareOne(name, legal, dba) {
    const i = nameParts(name), l = nameParts(legal), d = dba ? nameParts(dba) : null;
    if (i.base === l.base && i.suffix === l.suffix) return 'match';
    if (d && d.base && i.base === d.base && (!d.suffix || !i.suffix || i.suffix === d.suffix)) return 'dba';
    if (i.base === l.base && (!i.suffix || !l.suffix)) return 'suffix-missing';
    if (i.base === l.base) return 'entity';
    return 'mismatch';
  }
  function nameMatch(insured, legalName, dba) {
    if (!String(insured || '').trim()) return { result: 'missing', ok: false, text: 'Enter the named insured from the COI.' };
    if (!String(legalName || '').trim()) return { result: 'no-w9', ok: false, text: 'No W-9 legal name on file yet, so the named insured can\'t be compared.' };
    const names = splitDba(insured);
    const results = names.map(n => compareOne(n, legalName, dba));
    const rank = ['match', 'suffix-missing', 'dba', 'entity', 'mismatch'];
    const best = results.sort((a, b) => rank.indexOf(a) - rank.indexOf(b))[0];
    switch (best) {
      case 'match': return { result: 'match', ok: true, text: 'Named insured matches the W-9 legal name.' };
      case 'suffix-missing': return { result: 'suffix-missing', ok: false, text: 'Close: the COI says ' + insured + ', the W-9 says ' + legalName + '. One leaves off the company type. Confirm it\'s the same company.' };
      case 'dba': return { result: 'dba', ok: false, text: 'Named insured matches the DBA, not the W-9 legal name. Ask for a COI that names ' + legalName + ', or confirm the DBA is on the policy.' };
      case 'entity': return { result: 'entity', ok: false, text: 'Same name, different company type: the COI says ' + insured + ', the W-9 says ' + legalName + '. On paper those are two companies. Ask which one you\'re hiring.' };
      default: return { result: 'mismatch', ok: false, text: 'Named insured (' + insured + ') doesn\'t match the W-9 legal name (' + legalName + ')' + (dba ? ' or DBA (' + dba + ')' : '') + '. This policy may cover a different company.' };
    }
  }

  /* ---------- agreements changed since the vendor agreed (review fix 6) ---------- */
  function agreementsToReack(acknowledged, current) {
    const ack = new Map((acknowledged || []).map(a => [a.id, a]));
    return (current || []).filter(c => {
      const a = ack.get(c.id);
      return a && (a.version !== c.version || a.sha256 !== c.sha256);
    }).map(c => ({ id: c.id, name: c.name, agreed: ack.get(c.id).version, current: c.version }));
  }

  /* ---------- who is reviewing what (brief 9b) ---------- */
  const LOCK_MINUTES = 30;
  function lockState(lock, me, now) {
    if (!lock) return { held: false };
    const age = ((now ? new Date(now) : new Date()) - new Date(lock.at)) / 60000;
    const stale = age >= LOCK_MINUTES;
    const mine = samePerson(lock.name, me && me.name) && (!lock.device || !me.device || lock.device === me.device);
    return { held: !stale && !mine, stale, mine, name: lock.name, at: lock.at };
  }

  /* Sync tools leave copies with these names when two computers save the same file. */
  function isConflictCopy(name) {
    return /conflicted copy/i.test(name) ||
      /-(DESKTOP|LAPTOP|PC|MACBOOK|IMAC)[-\w]*(\.\w+)?$/i.test(name) ||
      /\((Case Conflict|conflict)[^)]*\)/i.test(name) ||
      /\s\(\d+\)(\.\w+)?$/.test(name);
  }

  /* ---------- Vendor Register.xlsx rows. No coverage or renewal columns (review fix 10 is open). ---------- */
  const REGISTER_HEAD = ['Vendor ID', 'Vendor', 'DBA', 'Type', 'Status', 'Folder', 'Email', 'Phone', 'Business type', 'State formed',
    'TIN type', 'TIN last 4', 'Payment', 'Bank', 'Account last 4', 'Bank change open', 'Invited', 'Last submission', 'Submissions', 'Agreements to re-acknowledge'];
  function registerRows(summaries, currentAgreements) {
    return summaries.slice().sort((a, b) => (a.id < b.id ? -1 : 1)).map(s => {
      const l = s.latest || {};
      const reack = agreementsToReack(s.acknowledged, currentAgreements).map(r => r.name).join('; ');
      return [s.id, l.legalName || s.name, l.dba || '', TYPE_LABEL[s.type] || s.type, STATUS_LABEL[s.status], STATUS_FOLDER[s.status],
        l.email || s.email || '', l.phone || '', ENTITY[l.entityType] || '', l.stateOfFormation || '', (l.tinType || '').toUpperCase(), l.tinLast4 || '',
        l.paymentMethod || '', l.bankName || '', l.bankLast4 || '', s.bank && s.bank.flagged && !s.bank.approved ? 'Yes' : '',
        String(s.invitedAt || '').slice(0, 10), s.submissions.length ? String(s.submissions[s.submissions.length - 1].at).slice(0, 10) : '',
        s.submissions.length, reack];
    });
  }

  return {
    TYPE_LABEL, STATUS_LABEL, STATUS_FOLDER, STATUS_CHIP, folderFor, EVENT_STATUS, formatId, parseId, nextId, safeName, vendorFolderName, stamp,
    sortEvents, summarize, describe, STALE_DAYS, inviteAge, checkTin, digitsOnly, formChecks, EMAIL_SAFE_BYTES, STEPS, STEP_LABEL, stepsFor, insuranceLines, NOTE_REASON, ENTITY, contactRoles, checkStep, phoneOk,
    SKIPPABLE_STEPS, canSkip, unfinishedSteps, CONTACT_NA_ROLES, contactNaAllowed, resolveContact, resolveContacts,
    submissionSummary, diffSubmissions, bankChanged, checkCallback, canApproveBankChange, samePerson, nameParts, nameMatch, agreementsToReack, LOCK_MINUTES, lockState,
    isConflictCopy, REGISTER_HEAD, registerRows, findGaps,
    DECISION_LABEL, DECISION_STATUS, reviewChecklist, checkDecision, needsSignoff, routeFor, canSignStep
  };
});
