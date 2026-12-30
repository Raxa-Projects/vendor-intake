/* Vendor Intake setup screen (design canvas board S1-Setup).
   The company picks the kind of work it does, sees the risk level that points to, and sets a few
   headline limits with sliders. Nothing is saved to the requirements here: the sliders fill in the
   Insurance requirements editor, where someone looks each group over and presses Save edits.
   The kind of work is saved in settings.json. */
window.VISetupScreen = function (api) {
  'use strict';
  const { state, h, chip, render, show, flash, me, S, TYPE_LABEL } = api;
  const U = window.VISetup;
  const RISK_CHIP = { low: 'ok', medium: 'warn', high: 'bad' };

  function groupsInUse() {
    return state.req.groups.filter(g => state.settings.vendorTypes.includes(g.vendorType) && g.status !== 'not-required');
  }

  function screen() {
    const saved = state.settings.work || {};
    let workId = saved.type || '';
    let tol = U.toleranceIndex(saved.tolerance);
    const riskBox = h('div', { id: 'risk-box' });
    const limitsBox = h('div', { id: 'setup-limits' });
    const msg = h('div');
    const values = {};   // groupId -> { 'line.key': amount }

    const radios = U.WORK_TYPES.map(w => {
      const r = h('input', { type: 'radio', name: 'work', id: 'work-' + w.id, value: w.id, checked: w.id === workId });
      r.addEventListener('change', () => { workId = w.id; msg.replaceChildren(); drawRisk(); drawLimits(); });
      return h('label', { class: 'check work-pick', for: 'work-' + w.id }, r, w.label);
    });

    const tolInput = h('input', { type: 'range', id: 'tolerance', min: '0', max: String(U.TOLERANCE.length - 1), step: '1', value: String(tol),
      'aria-label': 'How much risk you will take on', 'aria-valuetext': U.TOLERANCE[tol].label });
    tolInput.addEventListener('input', () => {
      tol = Number(tolInput.value);
      tolInput.setAttribute('aria-valuetext', U.TOLERANCE[tol].label);
      drawLimits();
    });

    function drawRisk() {
      const w = U.workType(workId);
      if (!w) return riskBox.replaceChildren(h('p', { class: 'small mute' }, 'Pick one to see your risk level and suggested limits.'));
      riskBox.replaceChildren(h('div', { class: 'banner ' + (w.risk === 'high' ? 'bad' : w.risk === 'medium' ? 'warn' : 'ok'), id: 'risk-level' },
        chip('Risk level: ' + U.RISK_LABEL[w.risk], RISK_CHIP[w.risk]), ' ', w.why));
    }

    function sliderRow(g, sl) {
      const id = 'sl-' + g.id + '-' + sl.line;
      const ladder = sl.ladderValues;
      const start = U.startIndex(sl, U.TOLERANCE[tol].id);
      const vals = values[g.id] || (values[g.id] = {});
      vals[sl.line + '.' + sl.key] = ladder[start];
      const out = h('output', { class: 'setup-val', id: 'val-' + g.id + '-' + sl.line, for: id }, U.money(ladder[start]));
      const range = h('input', { type: 'range', id, min: '0', max: String(ladder.length - 1), step: '1', value: String(start),
        'aria-label': g.label + ', ' + sl.label, 'aria-valuetext': U.money(ladder[start]) });
      range.addEventListener('input', () => {
        const v = ladder[Number(range.value)];
        vals[sl.line + '.' + sl.key] = v;
        out.textContent = U.money(v);
        range.setAttribute('aria-valuetext', U.money(v));
      });
      const marks = sl.line === 'umbrella'
        ? h('div', { class: 'setup-marks' }, ladder.map(v => h('span', { class: v === sl.floor ? 'floor' : v === sl.suggested ? 'suggested' : '' },
            U.money(v) + (v === sl.floor ? ' floor' : v === sl.suggested ? ' high risk' : ''))))
        : h('div', { class: 'setup-marks' }, h('span', {}, U.money(ladder[0])), h('span', {}, U.money(ladder[ladder.length - 1])));
      const now = sl.line === 'umbrella' && g.lines.find(l => l.id === 'umbrella').requirement === 'not-required'
        ? 'Not asked for yet' : 'Now ' + (sl.current == null ? 'not set' : U.money(sl.current));
      return h('div', { class: 'setup-row', 'data-slider': g.id + '.' + sl.line },
        h('div', {}, h('b', {}, sl.label), h('div', { class: 'small mute' }, sl.sub + '. ' + now + '.')),
        h('div', {}, range, marks),
        out);
    }

    function drawLimits() {
      const w = U.workType(workId);
      for (const k of Object.keys(values)) delete values[k];
      if (!w) return limitsBox.replaceChildren();
      const cards = [];
      for (const g of groupsInUse()) {
        const sliders = U.slidersFor(g, w.risk);
        if (!sliders.length) continue;
        cards.push(h('div', { class: 'card', id: 'setup-group-' + g.id },
          h('h3', {}, g.label), sliders.map(sl => sliderRow(g, sl))));
      }
      limitsBox.replaceChildren(
        h('div', { class: 'card' },
          h('h2', {}, 'How much risk will you take on?'),
          h('p', { class: 'small mute' }, 'This moves every limit below one step. Fine-tune each one after.'),
          tolInput,
          h('div', { class: 'row', style: 'justify-content:space-between' }, U.TOLERANCE.map(t => h('span', { class: 'small' }, t.label)))),
        ...(cards.length ? cards : [h('p', { class: 'mute' }, 'None of your vendor types has a line these sliders cover.')]),
        h('div', { class: 'banner warn', id: 'setup-source' },
          'Where the umbrella marks come from: $1M as a floor, and $5M for motor carriers in high-risk work like trucking, are the opinion of the person who made Vendor Intake, from his own work in risk management. They are not a sourced number or a standard. Other vendor groups start at $2M in high-risk work. The umbrella stops at $1M here; a vendor with less goes to your exception approver.'));
    }

    const apply = h('button', { class: 'btn pri', id: 'setup-apply', onclick: async () => {
      const w = U.workType(workId);
      if (!w) return msg.replaceChildren(h('div', { class: 'banner bad', role: 'alert' }, 'Pick the kind of work your company does first.'));
      const drafts = {}, order = [];
      for (const g of groupsInUse()) {
        const sliders = U.slidersFor(g, w.risk);
        const changes = U.changesFor(g, sliders, values[g.id] || {});
        if (changes.length) { drafts[g.id] = changes; order.push(g.id); }
      }
      const p = me();
      const work = { type: w.id, tolerance: U.TOLERANCE[tol].id, setAt: new Date().toISOString() };
      if (p.name && p.title) work.setBy = { name: p.name, title: p.title };
      state.settings = await S.writeSettings(state.root, Object.assign({}, state.settings, { work }));
      state.setupDrafts = drafts;
      state.setupOrder = order;
      if (!order.length) {
        state.msg = ['ok', 'Saved your kind of work. Your limits already match these sliders, so nothing needs saving.'];
      } else {
        state.groupId = order[0];
        const labels = order.map(id => state.req.groups.find(g => g.id === id).label);
        state.msg = ['ok', 'Filled in from Setup for ' + labels.join(', ') + '. Look over each one and press Save edits. Nothing counts until you save.'];
      }
      state.work = null;
      show('requirements');
    } }, 'Use these limits and review them');

    render(flash(),
      h('div', { class: 'card', id: 'setup' },
        h('p', { class: 'small mute', style: 'margin:0' }, 'Setup, step 1 of 2'),
        h('div', { class: 'row', style: 'justify-content:space-between;align-items:baseline' },
          h('h1', {}, 'Set your vendor requirements'), h('span', { class: 'small mute' }, 'You can change all of this later.')),
        h('h2', {}, 'What kind of work does your company do?'),
        h('div', { class: 'work-picks', role: 'radiogroup', 'aria-label': 'Kind of work' }, radios),
        riskBox),
      limitsBox,
      h('div', { class: 'card' },
        h('h3', {}, 'On every review checklist'),
        h('p', { class: 'small' }, 'Read the scope of work or rate sheet. Does the work fit the tier and limits?')),
      msg,
      h('div', { class: 'row', style: 'justify-content:space-between;align-items:center' },
        h('p', { class: 'small mute', style: 'max-width:640px;margin:0' }, 'These are recommendations, not rules. You set your own limits, and each group still needs your Save under Insurance requirements. General information, not legal or insurance advice.'),
        h('div', { class: 'row' },
          h('button', { class: 'btn', id: 'setup-skip', onclick: () => show('requirements') }, 'Skip for now'),
          apply)));
    drawRisk();
    drawLimits();
  }

  /* One line per change, for the editor's "from Setup" note. */
  function describeChanges(group, changes) {
    return (changes || []).map(c => {
      const sl = U.SLIDERS.find(s => s.line === c.line && s.key === c.key);
      const name = sl ? sl.label : c.line;
      return name + ': ' + U.money(c.target) + (c.minimum !== c.target ? ' target, ' + U.money(c.minimum) + ' minimum accepted' : '') + (c.requirement === 'always' ? ', now asked for' : '');
    });
  }

  return { screen, describeChanges, TYPE_LABEL };
};
