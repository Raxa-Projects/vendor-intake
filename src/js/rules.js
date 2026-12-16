/* Vendor Intake rules: pure functions, no DOM, no files.
   Runs in the browser (window.VIRules) and in Node tests (require). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.VIRules = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const RESULT = { PASS: 'pass', BELOW: 'below-target', FAIL: 'fail', INFO: 'needs-info', NA: 'n-a' };

  /* Compare one vendor limit to a requirement limit.
     At or above target = pass. Between minimum and target = below target (business decision).
     Under minimum = fail. Missing value = needs info. */
  function evaluateLimit(vendorValue, req) {
    if (!req || req.target == null) return RESULT.NA;
    if (vendorValue == null || vendorValue === '' || Number.isNaN(Number(vendorValue))) return RESULT.INFO;
    const v = Number(vendorValue);
    const min = req.minimum == null ? req.target : req.minimum;
    if (v >= req.target) return RESULT.PASS;
    if (v >= min) return RESULT.BELOW;
    return RESULT.FAIL;
  }

  /* Umbrella fill: an umbrella that counts toward a line adds its limit to the
     line's per-occurrence or per-claim limits (follow form), not to aggregates of other lines. */
  const FILLABLE = ['each-occurrence', 'combined-single-limit', 'el-each-accident'];
  function withUmbrella(lineId, limitKey, primary, umbrellaLimit, countsToward) {
    if (primary == null) return primary;
    if (!umbrellaLimit || !Array.isArray(countsToward) || !countsToward.includes(lineId)) return Number(primary);
    if (!FILLABLE.includes(limitKey)) return Number(primary);
    return Number(primary) + Number(umbrellaLimit);
  }

  /* Worst result across many results, for a line or a whole review. */
  const ORDER = [RESULT.FAIL, RESULT.INFO, RESULT.BELOW, RESULT.PASS, RESULT.NA];
  function worst(results) {
    let best = RESULT.NA;
    for (const r of results) if (ORDER.indexOf(r) < ORDER.indexOf(best)) best = r;
    return best;
  }

  /* AM Best: letter rating first, then financial size class. */
  const RATINGS = ['B-', 'B', 'B+', 'B++', 'A-', 'A', 'A+', 'A++'];
  const SIZES = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'XIII', 'XIV', 'XV'];
  function amBestAtLeast(actual, floor) {
    const ra = RATINGS.indexOf(actual.rating), rf = RATINGS.indexOf(floor.rating);
    const sa = SIZES.indexOf(actual.size), sf = SIZES.indexOf(floor.size);
    if (ra < 0 || rf < 0 || sa < 0 || sf < 0) return false;
    return ra >= rf && sa >= sf;
  }
  function evaluateAmBest(actual, rule) {
    if (!rule) return RESULT.NA;
    if (!actual || !actual.rating || !actual.size) return RESULT.INFO;
    if (amBestAtLeast(actual, rule.target)) return RESULT.PASS;
    if (amBestAtLeast(actual, rule.minimum)) return RESULT.BELOW;
    return RESULT.FAIL;
  }

  /* Scoring rubric, brief section 14. */
  function band(total) {
    if (total >= 9) return 'strong';
    if (total >= 7) return 'good';
    if (total >= 5) return 'fair';
    if (total >= 3) return 'weak';
    return 'dont-ship';
  }
  /* Recompute a score. Currency drops one point 12 months after checkedOn.
     industryOnly caps the total at 6. */
  function scoreTotal(score, opts) {
    const o = opts || {};
    const today = o.today ? new Date(o.today) : new Date();
    let currency = score.currency;
    if (score.checkedOn) {
      const checked = new Date(score.checkedOn + 'T00:00:00Z');
      const yearLater = new Date(checked); yearLater.setUTCFullYear(checked.getUTCFullYear() + 1);
      if (today >= yearLater) currency = Math.max(0, currency - 1);
    }
    let total = score.authority + currency + score.consensus + score.fit;
    const capped = !!o.industryOnly && total > 6;
    if (capped) total = 6;
    return { total, band: band(total), currency, capped };
  }
  const BAND_LABEL = { strong: 'Strong', good: 'Good', fair: 'Fair', weak: 'Weak', 'dont-ship': "Don't ship" };

  /* Weak and below: sample value is not prefilled (brief 14). */
  function prefillAllowed(score) {
    if (!score) return false;
    return ['strong', 'good', 'fair'].includes(band(score.total));
  }

  /* Checks JSON Schema can't express. Returns a list of plain-English problems. */
  function checkVersion(doc) {
    const problems = [];
    if (!doc || !Array.isArray(doc.groups)) return ['No requirement groups found.'];
    const seen = new Set();
    for (const g of doc.groups) {
      if (seen.has(g.id)) problems.push(`${g.label}: listed twice.`);
      seen.add(g.id);
      for (const l of g.lines || []) {
        for (const lim of l.limits || []) {
          if (lim.target != null && lim.minimum != null && lim.minimum > lim.target)
            problems.push(`${g.label}, ${l.label}, ${lim.label}: minimum accepted is higher than the target.`);
          if ((lim.target == null) !== (lim.minimum == null))
            problems.push(`${g.label}, ${l.label}, ${lim.label}: set both target and minimum, or neither.`);
          const live = g.status === 'accepted' || g.status === 'edited';
          if (live && l.requirement !== 'not-required' && lim.target == null)
            problems.push(`${g.label}, ${l.label}, ${lim.label}: needs a target before this group can be accepted.`);
        }
        for (const s of l.sources || [])
          if (doc.sources && !doc.sources[s.code]) problems.push(`${g.label}, ${l.label}: unknown source ${s.code}.`);
      }
      for (const c of g.conditions || []) {
        if (c.amBest && !amBestAtLeast(c.amBest.target, c.amBest.minimum))
          problems.push(`${g.label}, AM Best: minimum accepted is higher than the target.`);
      }
    }
    return problems;
  }

  /* Invites stay locked for a vendor type until every group of that type is decided. */
  function inviteGate(doc, vendorType) {
    const groups = (doc.groups || []).filter(g => g.vendorType === vendorType);
    if (!groups.length) return { open: false, waiting: [], reason: 'No requirements for this vendor type.' };
    const waiting = groups.filter(g => g.status === 'sample').map(g => g.label);
    return { open: waiting.length === 0, waiting, reason: waiting.length ? 'Accept, edit or mark not required first.' : '' };
  }

  /* Next version from the current one. Decision fields come from the person saving. */
  function nextVersion(current, groups, who, note, now) {
    const at = (now || new Date()).toISOString();
    return Object.assign({}, current, {
      version: (current.version || 0) + 1,
      previousVersion: current.version || 0,
      savedAt: at,
      savedBy: { name: who.name, title: who.title, at },
      changeNote: note || '',
      groups
    });
  }

  /* Renewal date = earliest expiry among the vendor's main coverages (brief 9b). */
  function renewalDate(group, policies, opts) {
    const o = opts || {};
    let lines = (group.mainCoverages || []).slice();
    if (o.drivesForWork && group.mainCoveragesIfDrives) lines = lines.concat(group.mainCoveragesIfDrives);
    if (o.trackAllPolicies) lines = Object.keys(policies || {});
    const dates = lines.map(id => policies && policies[id]).filter(Boolean).sort();
    return dates.length ? { date: dates[0], lines } : { date: null, lines };
  }

  /* ---------- COI check: one certificate against one requirement group ----------
     coi = {
       checkedOn: 'YYYY-MM-DD',
       policies: { <lineId>: { applies: true|false (if-applicable lines), carrier, amBest: {rating, size},
                               expires: 'YYYY-MM-DD', limits: { <limitKey>: dollars } } },
       conditions: { <conditionId>: true|false, 'notice-of-cancellation': days }
     }
     Returns per-line and per-condition results with plain-English reasons, and the worst of them. */
  const SOON_DAYS = 30;
  function dayNum(iso) { return Math.floor(Date.parse(String(iso).slice(0, 10) + 'T00:00:00Z') / 86400000); }
  function hasPolicy(p) {
    return !!p && (!!p.expires || !!p.carrier || Object.values(p.limits || {}).some(v => v != null && v !== ''));
  }
  function lineApplies(line, p) {
    if (line.requirement === 'always') return true;
    if (line.requirement === 'if-applicable') return p && typeof p.applies === 'boolean' ? p.applies : null;
    return false;
  }
  function evaluateCoi(group, coi) {
    const c = coi || {};
    const today = dayNum(c.checkedOn || new Date().toISOString());
    const pols = c.policies || {};
    const amRule = (group.conditions || []).find(x => x.amBest && x.required);
    const umbLine = (group.lines || []).find(l => l.id === 'umbrella');
    const umbPol = pols.umbrella;
    const umbLive = hasPolicy(umbPol) && umbPol.expires && dayNum(umbPol.expires) >= today;
    const umbLimit = umbLive ? Number((umbPol.limits || {})['each-occurrence']) || 0 : 0;
    const countsToward = umbLine ? umbLine.umbrellaCountsToward || [] : [];

    const lines = (group.lines || []).map(line => {
      const p = pols[line.id];
      const applies = lineApplies(line, p);
      const row = { id: line.id, label: line.label, requirement: line.requirement, applies, limits: [], reasons: [] };
      if (applies === false) {
        row.result = RESULT.NA;
        row.reasons.push(line.requirement === 'not-required' ? 'Not required for this vendor type.' : 'Marked as not applying to this vendor.');
        return row;
      }
      if (applies === null) {
        row.result = RESULT.INFO;
        row.reasons.push('Say whether this coverage applies to this vendor.');
        return row;
      }
      if (!hasPolicy(p)) {
        row.result = RESULT.INFO;
        row.reasons.push('Not shown on the COI.');
        return row;
      }
      const parts = [];
      for (const lim of line.limits || []) {
        const raw = (p.limits || {})[lim.key];
        const value = raw == null || raw === '' ? null : Number(raw);
        const filled = line.id === 'umbrella' ? value : withUmbrella(line.id, lim.key, value, umbLimit, countsToward);
        const result = evaluateLimit(filled, lim);
        row.limits.push({ key: lim.key, label: lim.label, value, filled, target: lim.target, minimum: lim.minimum, result });
        parts.push(result);
        if (result === RESULT.FAIL) row.reasons.push(`${lim.label}: ${money(filled)} is under the ${money(lim.minimum == null ? lim.target : lim.minimum)} minimum.`);
        if (result === RESULT.BELOW) row.reasons.push(`${lim.label}: ${money(filled)} is under the ${money(lim.target)} target but meets the minimum. Needs a business decision.`);
        if (result === RESULT.INFO) row.reasons.push(`${lim.label}: not shown on the COI.`);
        if (filled != null && value != null && filled !== value && result !== RESULT.NA) row.reasons.push(`${lim.label}: counts the ${money(umbLimit)} umbrella on top of ${money(value)}.`);
      }
      if (!p.expires) { parts.push(RESULT.INFO); row.reasons.push('No expiration date entered.'); }
      else {
        const left = dayNum(p.expires) - today;
        row.expires = p.expires;
        if (left < 0) { parts.push(RESULT.FAIL); row.reasons.push(`Expired ${p.expires}.`); }
        else if (left <= SOON_DAYS) row.reasons.push(`Expires in ${left} day${left === 1 ? '' : 's'} (${p.expires}). Ask for the renewal.`);
      }
      if (amRule) {
        const am = evaluateAmBest(p.amBest, amRule.amBest);
        row.amBest = am;
        parts.push(am);
        const floor = amRule.amBest.minimum || amRule.amBest.target;
        if (am === RESULT.INFO) row.reasons.push('Carrier AM Best rating not entered.');
        if (am === RESULT.FAIL) row.reasons.push(`Carrier rated ${p.amBest.rating} ${p.amBest.size}, under the ${floor.rating} ${floor.size} floor.`);
        if (am === RESULT.BELOW) row.reasons.push(`Carrier rated ${p.amBest.rating} ${p.amBest.size}, under the ${amRule.amBest.target.rating} ${amRule.amBest.target.size} target. Needs a business decision.`);
      }
      row.result = parts.length ? worst(parts) : RESULT.PASS;
      if (row.result === RESULT.NA) row.result = RESULT.PASS;
      return row;
    });

    const liveIds = new Set(lines.filter(l => l.applies === true).map(l => l.id));
    const answers = c.conditions || {};
    const conditions = (group.conditions || []).filter(x => !x.amBest).map(cond => {
      const row = { id: cond.id, label: cond.label, required: !!cond.required };
      const on = (cond.appliesTo || []).filter(id => liveIds.has(id));
      if (!cond.required) { row.result = RESULT.NA; row.reason = 'Not required.'; return row; }
      if (cond.appliesTo && !on.length) { row.result = RESULT.NA; row.reason = 'None of the lines it covers apply.'; return row; }
      row.appliesTo = on;
      const a = answers[cond.id];
      if (cond.noticeDays != null) {
        if (a == null || a === '' || Number.isNaN(Number(a))) { row.result = RESULT.INFO; row.reason = `Enter the notice days. Required: ${cond.noticeDays}.`; }
        else if (Number(a) >= cond.noticeDays) { row.result = RESULT.PASS; row.reason = `${Number(a)} days. Required: ${cond.noticeDays}.`; }
        else { row.result = RESULT.FAIL; row.reason = `${Number(a)} days is under the ${cond.noticeDays} required.`; }
        return row;
      }
      if (a === true) { row.result = RESULT.PASS; row.reason = 'Shown.'; }
      else if (a === false) { row.result = RESULT.FAIL; row.reason = 'Required but not shown on the COI or an endorsement.'; }
      else { row.result = RESULT.INFO; row.reason = 'Check the COI or endorsement and answer yes or no.'; }
      return row;
    });

    const overall = worst(lines.map(l => l.result).concat(conditions.map(x => x.result)));
    return { overall: overall === RESULT.NA ? RESULT.INFO : overall, lines, conditions };
  }
  const RESULT_LABEL = { pass: 'Meets', 'below-target': 'Below target', fail: 'Does not meet', 'needs-info': 'Needs info', 'n-a': 'N/A' };

  function money(v) {
    if (v == null || v === '') return '';
    const n = Number(v);
    if (n >= 1e6 && n % 1e5 === 0) return '$' + (n / 1e6).toString() + 'M';
    if (n >= 1e3 && n % 1e3 === 0) return '$' + (n / 1e3).toString() + 'k';
    return '$' + n.toLocaleString('en-US');
  }
  /* Accepts 1M, 1.5m, 500k, $250,000, 250000. Returns whole dollars or null. */
  function parseMoney(text) {
    if (text == null) return null;
    const t = String(text).trim().replace(/[$,\s]/g, '').toLowerCase();
    if (!t) return null;
    const m = t.match(/^(\d+(?:\.\d+)?)([km]?)$/);
    if (!m) return NaN;
    const mult = m[2] === 'm' ? 1e6 : m[2] === 'k' ? 1e3 : 1;
    return Math.round(Number(m[1]) * mult);
  }

  return {
    RESULT, evaluateLimit, withUmbrella, worst, amBestAtLeast, evaluateAmBest,
    band, BAND_LABEL, scoreTotal, prefillAllowed, checkVersion, inviteGate, nextVersion,
    renewalDate, money, parseMoney, evaluateCoi, RESULT_LABEL, SOON_DAYS
  };
});
