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
    renewalDate, money, parseMoney
  };
});
