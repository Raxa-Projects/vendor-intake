/* Vendor form help: "What this means" and the sample certificate.
   Opens in a dialog over any step, so the vendor never loses their place.
   "What this means" explains insurance words, so a form that asks for no insurance leaves it out
   and keeps only the short help under each step.
   The sample is built at Invite from the requirements the company accepted (config.insurance).
   It is guidance for the vendor's agent. Nothing here reads or checks a real certificate. */
(function () {
  'use strict';
  const C = window.VICoi;
  const CFG = JSON.parse(document.getElementById('vi-config').textContent) || {};
  const btn = document.getElementById('help-btn');
  const dlg = document.getElementById('help');
  if (!btn || !dlg || !CFG.vendorId) { if (btn) btn.hidden = true; return; }
  const co = (CFG.company && CFG.company.name) || 'the company';
  const spec = CFG.insurance || null;

  const style = document.createElement('style');
  style.textContent = C.CSS;
  document.head.append(style);

  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat(Infinity)) if (kid != null && kid !== false) el.append(kid.nodeType ? kid : String(kid));
    return el;
  }
  function safeName(s) { return String(s).replace(/[\\/:*?"<>|\x00-\x1f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || 'company'; }
  function download(text, name) {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/html' }));
    const a = h('a', { href: url, download: name, style: 'display:none' });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  function head(title, back) {
    return h('div', { class: 'help-head' },
      h('h1', { id: 'help-title', tabindex: '-1' }, title),
      back ? h('button', { class: 'btn', type: 'button', onclick: () => show('terms') }, 'Back') : null,
      h('button', { class: 'btn', type: 'button', id: 'help-close', onclick: () => dlg.close() }, 'Close'));
  }

  function terms() {
    return [head('What this means'),
      h('p', {}, 'Plain-English notes on the insurance words in this form. Your insurance agent can set most of this up, often the same day.'),
      C.vendorTerms(co).map(t => h('div', { class: 'card' }, h('h2', { style: 'margin-top:0' }, t.term), h('p', { style: 'margin:0' }, t.text))),
      h('button', { class: 'btn pri', type: 'button', id: 'help-sample', onclick: () => show('sample') }, 'See a sample certificate'),
      h('p', { class: 'small mute', style: 'margin-top:14px' }, 'General information, not legal or insurance advice. Your agent and your policy decide what applies to you.')];
  }
  function sample() {
    const box = h('div');
    box.innerHTML = C.bodyHtml(spec);   // every value is escaped in bodyHtml
    return [head('Sample certificate', true),
      h('p', {}, 'Show this to your insurance agent. It is built from what ' + co + ' asks for. The yellow box holds the wording that matters most.'),
      box,
      h('button', { class: 'btn pri', type: 'button', id: 'help-download', onclick: () => download(C.sampleHtml(spec), 'Sample certificate for ' + safeName(co) + '.html') },
        'Download this sample for my agent')];
  }
  const STEP_NAME = { welcome: 'Welcome', business: 'Your business', contacts: 'Contacts', tax: 'Tax (W-9)', payment: 'Payment', agreements: 'Agreements', sign: 'Review and sign', download: 'Download and send' };
  function stepView(step) {
    return [head('Help: ' + (STEP_NAME[step] || 'this step')),
      C.stepHelp(step, co).map(t => h('div', { class: 'card' }, h('h2', { style: 'margin-top:0' }, t.term), h('p', { style: 'margin:0' }, t.text))),
      spec ? h('button', { class: 'btn', type: 'button', id: 'help-all', onclick: () => show('terms') }, 'See all insurance terms') : null];
  }
  /* A ? button under each step's heading opens that step's notes. */
  function addStepButton() {
    const step = document.getElementById('step').dataset.step;
    const title = document.getElementById('step-title');
    if (!title || !C.stepHelp(step, co).length || document.getElementById('step-help')) return;
    title.after(h('button', { class: 'btn link stephelp', type: 'button', id: 'step-help', 'aria-haspopup': 'dialog',
      onclick: () => { show('step', step); dlg.showModal(); dlg.querySelector('#help-title').focus(); } }, '? Help with this step'));
  }
  document.addEventListener('vi:step', addStepButton);
  addStepButton();

  function show(view, step) {
    dlg.replaceChildren(h('div', { class: 'help-body' }, view === 'sample' ? sample() : view === 'step' ? stepView(step) : terms()));
    const t = dlg.querySelector('#help-title');
    if (t) t.focus();
  }

  btn.hidden = !spec;
  btn.addEventListener('click', () => { show('terms'); dlg.showModal(); dlg.querySelector('#help-title').focus(); });
  let opener = btn;
  document.addEventListener('click', e => { const b = e.target.closest('#help-btn, #step-help'); if (b) opener = b; }, true);
  dlg.addEventListener('close', () => (document.contains(opener) ? opener : btn).focus());
})();
