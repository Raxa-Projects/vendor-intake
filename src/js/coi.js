/* Vendor Intake help content and the sample certificate.
   Pure functions, no DOM, no files. Runs in the reviewer app, in the vendor form
   (window.VICoi) and in Node tests (require).
   The sample certificate is guidance only: it shows a vendor's agent what the company
   asks for. It never looks up, reads or checks a real certificate.
   The layout is original to Vendor Intake. It is not an ACORD form. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.VICoi = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const SHORT = {
    cgl: 'general liability', auto: 'auto liability', 'wc-el': "workers' comp", umbrella: 'umbrella',
    professional: 'professional liability', pollution: 'pollution liability', cyber: 'cyber liability',
    cargo: 'cargo', 'contingent-auto': 'contingent auto liability', 'contingent-cargo': 'contingent cargo',
    'broker-bond': 'broker bond or trust'
  };
  const TRIGGER = {
    'vehicles-on-site': 'you bring vehicles onto their sites',
    'drives-for-work': 'you drive for this work',
    'design-or-advice': 'your work includes design or professional advice',
    'environmental-work': 'your work involves pollutants or environmental cleanup',
    'sensitive-data': 'you handle their data or connect to their systems',
    hazmat: 'you haul hazardous materials',
    employees: 'you have employees'
  };
  const LIMIT_SHORT = {
    'each-occurrence': 'each occ.', 'general-aggregate': 'aggregate', 'products-completed-ops-aggregate': 'products and completed ops',
    'combined-single-limit': 'combined single limit', 'each-claim': 'each claim', aggregate: 'aggregate',
    'el-each-accident': 'EL each accident', 'el-disease-each-employee': 'EL disease each employee', 'el-disease-policy-limit': 'EL disease policy limit',
    'cargo-per-load': 'per load', 'bond-amount': 'bond or trust'
  };
  const POLICY_PREFIX = { cgl: 'GL', auto: 'CA', 'wc-el': 'WC', umbrella: 'UM', professional: 'PL', pollution: 'PO', cyber: 'CY', cargo: 'MC', 'contingent-auto': 'CN', 'contingent-cargo': 'CC', 'broker-bond': 'BD' };

  function live(group) { return !!group && (group.status === 'accepted' || group.status === 'edited'); }
  /* A coverage line the vendor has to meet, always or when it applies. */
  const required = l => l.requirement === 'always' || l.requirement === 'if-applicable';
  function anyRequired(group) { return !!group && (group.lines || []).some(required); }
  /* A tier asks a vendor for insurance only when it is in force and at least one coverage is required.
     A tier saved with every coverage set to Not required asks for nothing, the same as one marked not required. */
  function asks(group) { return live(group) && anyRequired(group); }
  /* The tiers a vendor's certificate can be checked against: each tier of the vendor type that is not set aside
     and has a coverage required. Tiers nobody has decided yet count, so the made-up sample vendors can be checked. */
  function coiGroups(groups, vendorType) {
    return (groups || []).filter(g => g.vendorType === vendorType && g.status !== 'not-required' && anyRequired(g));
  }
  /* Whether one vendor needs a certificate check before a plain approval. The review checklist and the certificate
     card both ask this, so they cannot disagree.
     A vendor is held to the tier on their own record while it is in force, so one invited under a tier that asks
     for nothing needs no check, whatever the other tiers ask. Two things bring the need back: the reviewer checked
     them against a tier that asks (their work changed), or their own tier is no longer in force. */
  function coiNeeded(groups, vendorType, ownId, checkedId) {
    const pool = coiGroups(groups, vendorType);
    if (!pool.length) return false;
    if (checkedId && pool.some(g => g.id === checkedId)) return true;
    const own = (groups || []).find(g => g.vendorType === vendorType && g.id === ownId);
    return !(live(own) && !anyRequired(own));
  }

  /* Which tier fits a vendor: the group's own text, else the shipped sample's (older saved versions have none). */
  const TIER_RULES = [
    'Pick the tier for the riskiest thing they will do, not the usual thing. An HVAC tech who welds on the roof is Tier 3.',
    'If you are not sure, pick the higher tier and ask your risk person.'];
  function whoFits(group, sampleGroups) {
    if (!group) return null;
    if (group.whoFits) return Object.assign({ fromSample: group.status === 'sample' }, group.whoFits);
    const s = (sampleGroups || []).find(x => x.id === group.id);
    return s && s.whoFits ? Object.assign({ fromSample: true }, s.whoFits) : null;
  }

  function money(v) {
    const n = Number(v);
    if (!Number.isFinite(n)) return '';
    if (n >= 1e6 && n % 1e5 === 0) return '$' + (n / 1e6) + 'M';
    if (n >= 1e3 && n % 1e3 === 0) return '$' + (n / 1e3) + 'k';
    return '$' + n.toLocaleString('en-US');
  }
  function list(words) {
    if (words.length < 2) return words.join('');
    return words.slice(0, -1).join(', ') + ' and ' + words[words.length - 1];
  }
  function limitsText(line) {
    const out = [];
    if (line.statutory) out.push('Statutory');
    for (const l of line.limits || []) if (l.target != null) out.push(money(l.target) + ' ' + (LIMIT_SHORT[l.key] || l.label));
    return out;
  }

  /* The sample certificate for one requirements group. Null when the group is not decided
     or asks for no insurance. Everything comes from the group the company accepted. */
  function sampleSpec(group, company, opts) {
    if (!asks(group)) return null;
    const o = opts || {};
    const co = (company && company.name) || 'the company';
    const lines = group.lines.filter(required);
    const has = id => lines.some(l => l.id === id);
    const cond = id => (group.conditions || []).find(c => c.id === id && c.required) || null;
    const onLines = c => (c && c.appliesTo ? c.appliesTo : []).filter(has);
    const names = ids => list(ids.map(id => SHORT[id] || id));

    const year = (o.today ? new Date(o.today) : new Date()).getUTCFullYear() % 100;
    const dates = '01/01/' + String(year).padStart(2, '0') + ' to 01/01/' + String((year + 1) % 100).padStart(2, '0');
    const insurers = {};
    let next = 0;
    const row = (l, i) => {
      const key = l.id === 'wc-el' ? 'wc' : l.id === 'auto' || l.id === 'cgl' ? 'a' : l.id;
      if (!insurers[key]) insurers[key] = 'Insurer ' + 'ABCDEFGHIJ'[next++ % 10];
      return { id: l.id, label: l.label, policy: insurers[key] + ', ' + (POLICY_PREFIX[l.id] || 'PO') + '-000000' + (i + 1), dates, limits: limitsText(l),
        when: l.requirement === 'if-applicable' ? (TRIGGER[l.appliesWhen] || 'it applies to your work') : null };
    };
    const rows = lines.filter(l => l.requirement === 'always').map(row);
    const ifApplicable = lines.filter(l => l.requirement === 'if-applicable').map((l, i) => row(l, rows.length + i));

    const ai = cond('additional-insured-ongoing');
    const aiDone = cond('additional-insured-completed');
    const pnc = cond('primary-noncontributory');
    const waiver = cond('waiver-of-subrogation');
    const notice = cond('notice-of-cancellation');
    const best = cond('am-best');
    const aiLines = onLines(ai);
    const sentences = [];
    if (aiLines.length) {
      const parts = aiLines.map(id => id === 'cgl' && aiDone && onLines(aiDone).includes('cgl') ? SHORT.cgl + ' (ongoing and completed work)' : SHORT[id]);
      const pncLines = onLines(pnc);
      const sameP = pncLines.length && pncLines.every(id => aiLines.includes(id)) && aiLines.every(id => pncLines.includes(id));
      sentences.push(co + ', its officers and employees are additional insureds on ' + list(parts) +
        (sameP ? ', on a primary and noncontributory basis,' : '') + ' as required by written contract.');
      if (pncLines.length && !sameP) sentences.push('Coverage is primary and noncontributory on ' + names(pncLines) + '.');
    } else if (onLines(pnc).length) {
      sentences.push('Coverage is primary and noncontributory on ' + names(onLines(pnc)) + ' as required by written contract.');
    }
    if (onLines(waiver).length) sentences.push('Waiver of subrogation in favor of ' + co + ' applies to ' + names(onLines(waiver)) + '.');
    const umb = (group.lines || []).find(l => l.id === 'umbrella' && l.requirement !== 'not-required');
    if (umb && (umb.underlyingMustList || []).length) sentences.push('Umbrella follows form over ' + names(umb.underlyingMustList) + '.');
    if (sentences.length) sentences.push('Endorsements attached.');

    const endorsements = [];
    if (aiLines.includes('cgl')) endorsements.push('Additional insured endorsement, ongoing work (CG 20 10 or equivalent)');
    if (aiDone && onLines(aiDone).includes('cgl')) endorsements.push('Additional insured endorsement, completed work (CG 20 37 or equivalent)');
    for (const id of aiLines.filter(id => id !== 'cgl')) endorsements.push('Additional insured endorsement for ' + SHORT[id]);
    if (onLines(waiver).length) endorsements.push('Waiver of subrogation endorsements for ' + names(onLines(waiver)));
    if (onLines(pnc).length) endorsements.push('Primary and noncontributory endorsement, if it is not part of the additional insured form');
    if (notice) endorsements.push('Notice of cancellation endorsement (' + (notice.noticeDays || 30) + ' days), if your insurer offers one');

    const bestText = best && best.amBest && best.amBest.minimum ? best.amBest.minimum.rating + ' ' + best.amBest.minimum.size : null;
    const accepted = [
      'Blanket endorsements that cover anyone you agree to add in a written contract',
      umb || has('cgl') ? 'An umbrella or excess policy that makes up the difference to the limits asked for' : null,
      'Policy dates that cover the whole job',
      bestText ? 'Insurers rated ' + bestText + ' or better by AM Best' : null
    ].filter(Boolean);
    const sentBack = [
      aiLines.length ? co + ' named only as certificate holder, with no additional insured endorsement' : null,
      endorsements.length ? 'Wording like "endorsement available on request" instead of the endorsement pages' : null,
      'Expired or future-dated policies',
      'Limits under what is asked for, with no umbrella to make up the difference',
      bestText ? 'Insurers rated below ' + bestText + ' by AM Best' : null
    ].filter(Boolean);

    return {
      kind: 'vendor-intake/sample-certificate', groupId: group.id, groupLabel: group.label, company: co,
      holder: co, insured: o.vendorName || 'Sample Vendor LLC', agent: 'Example Insurance Agency', agentPhone: '(555) 010-0170',
      rows, ifApplicable, description: sentences.join(' '), endorsements, accepted, sentBack,
      noticeDays: notice ? (notice.noticeDays || 30) : null, amBest: bestText
    };
  }

  /* ---------- HTML for the sample. Every value is escaped. ---------- */
  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  const CSS = [
    '.coi{position:relative;border:2px solid #1f2a37;border-radius:6px;background:#fff;color:#1f2a37;padding:14px;font:13px/1.4 system-ui,-apple-system,"Segoe UI",sans-serif;overflow:hidden}',
    '.coi .wm{position:absolute;top:40%;left:50%;transform:translate(-50%,-50%) rotate(-24deg);font-size:72px;font-weight:800;letter-spacing:6px;color:rgba(185,28,28,.13);pointer-events:none;white-space:nowrap}',
    '.coi h3{margin:0 0 2px;font-size:16px;letter-spacing:1px}.coi .tag{display:inline-block;background:#b91c1c;color:#fff;font-size:11px;font-weight:700;padding:1px 8px;border-radius:3px;margin-left:6px;vertical-align:2px}',
    '.coi .two{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:10px;margin:10px 0}.coi .lab{font-size:11px;text-transform:uppercase;letter-spacing:.5px;color:#5b6675}',
    '.coi table{width:100%;border-collapse:collapse;margin:8px 0}.coi th,.coi td{border:1px solid #c9d1db;padding:5px 7px;text-align:left;vertical-align:top}.coi th{background:#f1f4f7;font-size:11px;text-transform:uppercase}',
    '.coi .desc{border:2px dashed #c58a00;background:#fff8e1;padding:8px;border-radius:4px}.coi .note{font-size:11px;color:#8a5a00;font-weight:600}',
    '.coi-list h4{margin:14px 0 4px}.coi-list ul{margin:0;padding-left:20px}.coi-list li{margin:3px 0}.coi-foot{font-size:12px;color:#5b6675;margin-top:10px}'
  ].join('\n');

  function bodyHtml(spec) {
    if (!spec) return '';
    const tr = r => '<tr><td>' + esc(r.label) + (r.when ? '<br><span class="note">Only if ' + esc(r.when) + '</span>' : '') + '<br>' + esc(r.policy) +
      '</td><td>' + esc(r.dates) + '</td><td>' + r.limits.map(esc).join('<br>') + '</td></tr>';
    const ul = (title, items) => items.length ? '<h4>' + esc(title) + '</h4><ul>' + items.map(i => '<li>' + esc(i) + '</li>').join('') + '</ul>' : '';
    return '<div class="coi" role="group" aria-label="Sample certificate of insurance with made-up data">' +
      '<div class="wm" aria-hidden="true">SAMPLE</div>' +
      '<h3>PROOF OF INSURANCE<span class="tag">SAMPLE</span></h3>' +
      '<div class="two"><div><div class="lab">Insured (you)</div>' + esc(spec.insured) + '<br>100 Sample Way, Anytown, ST</div>' +
      '<div><div class="lab">Agent</div>' + esc(spec.agent) + '<br>' + esc(spec.agentPhone) + '</div></div>' +
      '<table><thead><tr><th>Coverage</th><th>Dates</th><th>Limits</th></tr></thead><tbody>' + spec.rows.map(tr).join('') + spec.ifApplicable.map(tr).join('') + '</tbody></table>' +
      (spec.description ? '<div class="lab">Description of operations</div><div class="desc"><span class="note">This wording matters most.</span><br>' + esc(spec.description) + '</div>' : '') +
      '<div class="two"><div><div class="lab">Certificate holder</div>' + esc(spec.holder) + '<br>Address on file</div>' +
      '<div><div class="lab">Signed by</div>Authorized representative of the agent</div></div>' +
      '<div class="coi-foot">Made-up policy data. An original Vendor Intake layout, not an ACORD form.</div></div>' +
      '<div class="coi-list">' + ul('Attach these with the certificate', spec.endorsements) + ul('Usually accepted', spec.accepted) + ul('Usually sent back', spec.sentBack) + '</div>' +
      '<p class="coi-foot">General information, not legal or insurance advice. ' + esc(spec.company) + ' decides what it accepts.</p>';
  }

  /* A standalone page the vendor can download, print or email to their agent. */
  function sampleHtml(spec) {
    if (!spec) return '';
    return '<!DOCTYPE html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
      '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'">' +
      '<title>Sample certificate for ' + esc(spec.company) + '</title><style>body{max-width:760px;margin:20px auto;padding:0 14px;font:14px/1.45 system-ui,sans-serif;color:#1f2a37}' + CSS + '<\/style></head><body>' +
      '<h1 style="font-size:20px">Sample certificate for ' + esc(spec.company) + '</h1>' +
      '<p>For your insurance agent: this shows what ' + esc(spec.company) + ' asks to see on your certificate of insurance. The policy data is made up.</p>' +
      bodyHtml(spec) + '</body></html>\n';
  }

  /* ---------- glossary ---------- */
  /* vendor: short plain note shown in the vendor form ({co} is the company name).
     what, asked, watch: columns of the reviewer help table. */
  const TERMS = [
    { id: 'coi', term: 'Certificate of insurance (COI)',
      vendor: "A one- or two-page summary your agent issues that shows your policies, dates and limits. It's proof of coverage, but it doesn't change your policy.",
      what: "The agent's summary of the vendor's policies. Information only; it doesn't change coverage.",
      asked: 'A current certificate plus the endorsement pages your contract calls for.',
      watch: "A certificate alone doesn't prove additional insured status." },
    { id: 'additional-insured', term: 'Additional insured',
      vendor: 'Adds {co} to your policy for claims that come from your work for them. It needs an endorsement on your policy. Being listed as the certificate holder is not the same thing.',
      what: "Your company covered under the vendor's policy for claims from the vendor's work.",
      asked: 'GL ongoing and completed operations (CG 20 10 and CG 20 37 or equivalent), plus auto.',
      watch: 'Certificate holder only; ongoing without completed operations; scheduled endorsements that leave you off.' },
    { id: 'endorsement', term: 'Endorsement',
      vendor: 'A page that changes or adds to a policy. Attach the actual endorsement pages, not just a line on the certificate that says they exist.',
      what: 'A form that changes or adds to a policy.',
      asked: 'The endorsement pages themselves, attached to the certificate.',
      watch: '"Available on request" instead of the pages.' },
    { id: 'primary-noncontributory', term: 'Primary and noncontributory',
      vendor: "Your policy pays first for claims from your work, and doesn't ask {co}'s insurance to share the cost.",
      what: "The vendor's policy responds first and doesn't seek a share from yours.",
      asked: 'On GL and auto, by endorsement or in the additional insured form.',
      watch: 'Certificate wording with no endorsement behind it.' },
    { id: 'waiver-of-subrogation', term: 'Waiver of subrogation',
      vendor: "Your insurer agrees not to go after {co} to get back what it paid on a claim. It's set per policy, so it may be needed on general liability, auto and workers' comp.",
      what: 'The vendor\'s insurer gives up the right to recover from you after paying a claim.',
      asked: "GL, auto and workers' comp, each by endorsement.",
      watch: "Missing on workers' comp is a common gap." },
    { id: 'umbrella', term: 'Umbrella or excess, follow form',
      vendor: 'Extra limits on top of your general liability, auto and employer\'s liability. It can make up the difference when a policy is under the limit asked for.',
      what: "Extra limits over the vendor's GL, auto and EL, on the same terms.",
      asked: 'An underlying schedule that lists GL, auto and EL.',
      watch: 'Umbrellas that leave out auto or EL; your requirements set whether it counts toward limits.' },
    { id: 'limits', term: 'Each occurrence and aggregate',
      vendor: 'Each occurrence is the most the policy pays for one claim. Aggregate is the most it pays for all claims in the policy year.',
      what: 'Per-claim and per-year caps on what the policy pays.',
      asked: 'Your Insurance requirements screen sets the target and minimum for each.',
      watch: 'An aggregate shared across many projects can run out.' },
    { id: 'notice-of-cancellation', term: 'Notice of cancellation',
      vendor: 'A promise to tell {co} before a policy cancels. Most certificates can\'t promise this on their own; ask your agent for the endorsement if your insurer offers one.',
      what: 'Advance notice to you before a policy cancels.',
      asked: '30 days, by endorsement if the insurer offers it.',
      watch: 'Most certificates say notice follows the policy, so the certificate alone is not a promise.' },
    { id: 'claims-made', term: 'Claims-made and retro date',
      vendor: 'Professional and some pollution policies pay claims made while the policy is active. The retro date should be on or before your work starts.',
      what: 'Policies that pay claims made while active, for work after the retro date.',
      asked: 'A retro date on or before the work starts, and a tail after it ends.',
      watch: 'Retro dates after the work began.' },
    { id: 'am-best', term: 'AM Best rating',
      vendor: "An outside rating of your insurer's financial strength and size. Your agent can tell you your insurer's rating.",
      what: "An outside rating of the insurer's financial strength and size.",
      asked: 'A- VII or better is common; your Insurance requirements screen sets yours.',
      watch: 'Unrated or non-admitted insurers; check with your broker.' }
  ];
  /* Short help for each vendor form step: two or three plain notes, {co} is the company name. */
  const STEP_HELP = {
    welcome: [
      ['Passphrase', '{co} gives you a short code by phone. It locks your finished file so only they can open it.'],
      ['Nothing is sent', 'This form never goes online. At the end you download one file and email it yourself.']],
    business: [
      ['Legal name', 'The exact name on your tax return. It has to match your W-9.'],
      ['DBA', '"Doing business as." The trade name customers know, if it is different from your legal name.'],
      ['Remit-to address', 'Where {co} mails payments.']],
    contacts: [
      ['Why so many contacts', '{co} needs to know who to call for each kind of question. One person can fill more than one role.'],
      ['Accounts receivable', 'The person who handles your invoices and payments.'],
      ['Banking contact', 'The person {co} calls to confirm your bank details before paying you.']],
    tax: [
      ['W-9', 'The IRS form that gives {co} your legal name and tax ID. Sign it and attach it here.'],
      ['Tax ID (TIN)', 'Your EIN, or your Social Security number if you are a sole proprietor. Only the last 4 digits go in the file, and it is never saved on this device.']],
    payment: [
      ['No full account numbers', 'Never type a full bank account number here or in email. {co} gets it through a secure channel.'],
      ['Callback', 'Before paying a new or changed account, {co} calls you on a number it already has. This stops payment fraud.']],
    insurance: [
      ['Certificate of insurance (COI)', 'A one-page summary of your policies from your insurance agent. Ask them for one made out to {co}, with the endorsements.'],
      ['Different from the ask', 'If a coverage or limit is different from what {co} asks for, add a note. {co} reads it and decides.']],
    agreements: [
      ['What you are agreeing to', 'Read each document. Your file records which version you agreed to.'],
      ['Questions', 'Ask {co} before you agree if anything is unclear. You can come back to this step.']],
    sign: [
      ['Typed signature', 'Typing your name and checking the boxes signs the form electronically.'],
      ['Sign on paper', 'Prefer paper? Print the page, sign it and attach a photo of it.']],
    final: [
      ['Final copy', 'This is exactly what {co} gets. After you lock it, changes mean sending a new file.'],
      ['File size', 'Email can only carry so much. Big photos are made smaller for you, and this step says if one is still too big.']],
    download: [
      ['Locked file', 'One file holds your answers and attachments. Only the passphrase opens it.'],
      ['Check code', 'A short code that proves the file was not changed. Read it to {co} if they ask.']]
  };
  function stepHelp(step, companyName) {
    const co = companyName || 'the company';
    return (STEP_HELP[step] || []).map(([term, text]) => ({ term, text: text.replace(/\{co\}/g, co) }));
  }

  function vendorTerms(companyName) {
    const co = companyName || 'the company';
    return TERMS.map(t => ({ id: t.id, term: t.term, text: t.vendor.replace(/\{co\}/g, co) }));
  }

  return { SHORT, TRIGGER, live, anyRequired, asks, coiGroups, coiNeeded, TIER_RULES, whoFits, money, limitsText, sampleSpec, esc, CSS, bodyHtml, sampleHtml, TERMS, vendorTerms, STEP_HELP, stepHelp };
});
