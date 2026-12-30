/* Vendor Intake setup: the kind of work a company does, the risk level that comes from it,
   and suggested limits for a few headline lines. Pure functions, no DOM, no files.
   Runs in the browser (window.VISetup) and in Node tests (require).

   Nothing here is a rule. The risk levels and the umbrella marks are the opinion of the person
   who made Vendor Intake, not a sourced number. The company sets its own limits, and every
   suggestion still goes through the Insurance requirements editor, where someone saves it. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.VISetup = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const M = 1000000, K = 1000;

  /* Type of work, and the risk level it points to. Trucking is high in the author's view because
     trucking crashes are a common source of very large jury awards. The other four are starting
     points for the company to change. */
  const WORK_TYPES = [
    { id: 'trucking', label: 'Trucking and shipping', risk: 'high',
      why: 'Your vendors haul freight on public roads for you. In our view, trucking crashes are a common source of very large jury awards, so the suggested limits start higher.' },
    { id: 'construction', label: 'Construction', risk: 'high',
      why: 'Your vendors work on job sites with heavy equipment, heights and other trades around them, so the suggested limits start higher.' },
    { id: 'manufacturing', label: 'Manufacturing', risk: 'medium',
      why: 'Your vendors work around machines, stock and your own crew.' },
    { id: 'property', label: 'Property management', risk: 'medium',
      why: 'Your vendors work in buildings where tenants and the public come and go.' },
    { id: 'offices', label: 'Offices and retail', risk: 'low',
      why: 'Most of your vendors deliver goods or work in offices and stores.' }
  ];
  const RISK_LABEL = { low: 'Low', medium: 'Medium', high: 'High' };

  /* How much risk the company will take on. Careful moves every slider one step up, Take more risk one step down. */
  const TOLERANCE = [
    { id: 'careful', label: 'Careful: higher limits', shift: 1 },
    { id: 'balanced', label: 'Balanced', shift: 0 },
    { id: 'more', label: 'Take more risk: lower limits', shift: -1 }
  ];

  /* The steps each slider can stop on. The umbrella stops at $1M: anything lower goes to the exception approver. */
  const UMBRELLA_FLOOR = 1 * M;
  const LADDERS = {
    umbrella: [1 * M, 2 * M, 3 * M, 4 * M, 5 * M, 10 * M],
    liability: [500 * K, 1 * M, 2 * M, 3 * M, 5 * M],
    cargo: [50 * K, 100 * K, 150 * K, 250 * K, 500 * K]
  };
  /* Suggested umbrella by risk level: the author's opinion. $1M as a floor for everyone, $5M for high-risk work. */
  const UMBRELLA_SUGGESTED = { low: 1 * M, medium: 2 * M, high: 5 * M };
  const AUTHOR_NOTE = 'Umbrella: the $1M floor, and $5M for motor carriers in high-risk work like trucking, are the opinion of the person who made Vendor Intake, not a sourced number. Set your own.';

  /* The headline lines the setup page offers a slider for, when a group has them. */
  const SLIDERS = [
    { line: 'umbrella', key: 'each-occurrence', ladder: 'umbrella', label: 'Umbrella or excess', sub: 'Each occurrence' },
    { line: 'cgl', key: 'each-occurrence', ladder: 'liability', label: 'General liability', sub: 'Each occurrence' },
    { line: 'auto', key: 'combined-single-limit', ladder: 'liability', label: 'Auto liability', sub: 'Combined single limit' },
    { line: 'contingent-auto', key: 'combined-single-limit', ladder: 'liability', label: 'Contingent auto', sub: 'Combined single limit' },
    { line: 'cargo', key: 'cargo-per-load', ladder: 'cargo', label: 'Cargo', sub: 'Per load' },
    { line: 'contingent-cargo', key: 'cargo-per-load', ladder: 'cargo', label: 'Contingent cargo', sub: 'Per load' }
  ];

  function workType(id) { return WORK_TYPES.find(w => w.id === id) || null; }
  function toleranceIndex(id) { const i = TOLERANCE.findIndex(t => t.id === id); return i < 0 ? 1 : i; }

  /* Index of the ladder step nearest to a value. A value under the first step snaps to it. */
  function snap(ladder, value) {
    if (value == null || Number.isNaN(Number(value))) return null;
    let best = 0;
    for (let i = 1; i < ladder.length; i++) if (Math.abs(ladder[i] - value) < Math.abs(ladder[best] - value)) best = i;
    return best;
  }
  function clampIndex(ladder, i) { return Math.max(0, Math.min(ladder.length - 1, i)); }

  /* The sliders for one requirement group: which lines, where each starts, and the umbrella marks.
     Umbrella starts at the company's own umbrella target if it set one, else at the suggestion for the risk level.
     Other lines start at the group's current target. */
  /* $5M is for motor carriers only. In high-risk work every other group starts at the medium suggestion, $2M. */
  function isMotorCarrier(group) { return group.vendorType === 'motor-carrier' || group.id === 'motor-carrier'; }
  function umbrellaSuggestion(group, risk) {
    const r = UMBRELLA_SUGGESTED[risk] ? risk : 'low';
    return r === 'high' && !isMotorCarrier(group) ? UMBRELLA_SUGGESTED.medium : UMBRELLA_SUGGESTED[r];
  }

  function slidersFor(group, risk) {
    const out = [];
    for (const sl of SLIDERS) {
      const line = (group.lines || []).find(l => l.id === sl.line);
      if (!line) continue;
      const lim = (line.limits || []).find(x => x.key === sl.key);
      if (!lim) continue;
      const ladder = LADDERS[sl.ladder];
      let base;
      if (sl.line === 'umbrella') {
        const own = line.requirement !== 'not-required' && lim.target != null ? lim.target : null;
        base = snap(ladder, own != null ? Math.max(own, UMBRELLA_FLOOR) : umbrellaSuggestion(group, risk));
      } else {
        if (line.requirement === 'not-required' || lim.target == null) continue;
        base = snap(ladder, lim.target);
      }
      out.push(Object.assign({}, sl, { ladderValues: ladder, base, current: lim.target == null ? null : lim.target,
        floor: sl.line === 'umbrella' ? UMBRELLA_FLOOR : null,
        suggested: sl.line === 'umbrella' ? umbrellaSuggestion(group, 'high') : null }));
    }
    return out;
  }

  /* Where a slider sits after the tolerance step: one step up for Careful, one down for Take more risk. */
  function startIndex(slider, tolerance) {
    return clampIndex(slider.ladderValues, slider.base + TOLERANCE[toleranceIndex(tolerance)].shift);
  }

  /* What saving these sliders would change in one group. values: { 'line.key': amount }.
     Only lines whose amount differs from the group, plus an umbrella that isn't asked for yet, make a change. */
  function changesFor(group, sliders, values) {
    const changes = [];
    for (const sl of sliders) {
      const v = values[sl.line + '.' + sl.key];
      if (v == null) continue;
      const line = group.lines.find(l => l.id === sl.line);
      const lim = line.limits.find(x => x.key === sl.key);
      if (sl.line === 'umbrella') {
        const v2 = Math.max(v, UMBRELLA_FLOOR);
        if (line.requirement === 'always' && lim.target === v2 && lim.minimum === UMBRELLA_FLOOR) continue;
        changes.push({ line: sl.line, key: sl.key, target: v2, minimum: UMBRELLA_FLOOR, requirement: 'always' });
      } else {
        if (lim.target === v) continue;
        /* The minimum follows the target when the two were the same; it never ends up above the target. */
        const minimum = lim.minimum == null || lim.minimum === lim.target || lim.minimum > v ? v : lim.minimum;
        changes.push({ line: sl.line, key: sl.key, target: v, minimum });
      }
    }
    return changes;
  }

  /* A copy of the group with the changes made. An umbrella turned on here is marked as the author's opinion. */
  function applyChanges(group, changes) {
    const g = JSON.parse(JSON.stringify(group));
    for (const c of changes || []) {
      const line = g.lines.find(l => l.id === c.line);
      if (!line) continue;
      const lim = line.limits.find(x => x.key === c.key);
      if (!lim) continue;
      lim.target = c.target;
      lim.minimum = c.minimum;
      if (c.requirement) {
        line.requirement = c.requirement;
        if (line.id === 'umbrella') {
          if (!line.score) line.basis = 'author-opinion';
          if (!String(line.note || '').includes(AUTHOR_NOTE)) line.note = (line.note ? line.note + ' ' : '') + AUTHOR_NOTE;
        }
      }
    }
    return g;
  }

  function money(v) {
    if (v == null) return '';
    if (v >= M) return '$' + (v / M) + 'M';
    if (v >= K) return '$' + (v / K) + 'k';
    return '$' + v;
  }

  return { WORK_TYPES, RISK_LABEL, TOLERANCE, LADDERS, UMBRELLA_FLOOR, UMBRELLA_SUGGESTED, AUTHOR_NOTE, SLIDERS, umbrellaSuggestion,
    workType, toleranceIndex, snap, slidersFor, startIndex, changesFor, applyChanges, money };
});
