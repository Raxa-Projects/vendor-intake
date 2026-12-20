/* Vendor Intake vendor form, build step 2 shell:
   Welcome, Business, Contacts, Tax, Payment, Agreements, Sign, Download.
   Runs in any browser, phones included. Never opens a folder, never goes online.
   The tax ID is never autosaved or saved in a copy (review fix 2). */
(function () {
  'use strict';
  const Z = window.VIZip, SEAL = window.VISeal, V = window.VIVendor;
  const CFG = JSON.parse(document.getElementById('vi-config').textContent);
  const app = document.getElementById('step');
  const MAX_FILE = 10 * 1024 * 1024;
  const FILE_TYPES = '.pdf,.jpg,.jpeg,.png,.heic,application/pdf,image/jpeg,image/png,image/heic';

  if (!CFG || !CFG.vendorId) {
    app.textContent = 'This vendor form has no company settings. Ask the company for a new form.';
    return;
  }

  const KEY = 'vi.form.' + CFG.formId;
  const steps = V.stepsFor(CFG);
  const ctxFiles = {};          // attachments live in memory only
  let tin = '';                 // never stored
  let built = null;             // last download, for the check code
  let storageOk = true;         // false in private mode or when storage is full
  let F = load();
  /* Saved progress opens on Welcome with a Continue button, never straight into a step. */
  let resume = F._step > 0 ? { step: Math.min(F._step, steps.length - 2), at: F._savedAt || '' } : null;
  let idx = 0;

  document.getElementById('company').textContent = CFG.company.name;
  document.getElementById('logo').textContent = initials(CFG.company.name);
  document.title = 'Vendor setup form: ' + CFG.company.name;

  /* ---------- helpers ---------- */
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'value') el.value = v;
      else if (k === 'checked') el.checked = !!v;
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat(Infinity)) if (kid != null && kid !== false) el.append(kid.nodeType ? kid : String(kid));
    return el;
  }
  function initials(name) { return String(name || '').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join(''); }
  function get(path) { return path.split('.').reduce((o, k) => (o ? o[k] : undefined), F); }
  function set(path, v) {
    const parts = path.split('.'); let o = F;
    for (const k of parts.slice(0, -1)) o = o[k] = o[k] || {};
    o[parts[parts.length - 1]] = v;
    save();
  }
  function blank() { return { business: {}, contacts: {}, tax: { tinType: 'ein' }, payment: {}, insurance: { notes: {} }, agreements: {}, sign: {}, skipped: {} }; }
  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) { const f = JSON.parse(raw); delete f.tin; return Object.assign(blank(), f); }
    } catch (e) { /* storage off or full: start fresh */ }
    return blank();
  }
  function save() {
    F._savedAt = new Date().toISOString();
    try {
      const copy = Object.assign({}, F, { _step: idx }); delete copy.tin;
      localStorage.setItem(KEY, JSON.stringify(copy));
      storageOk = true;
    } catch (e) { storageOk = false; /* private mode or full: progress is not saved, the form still works */ }
    showSaved();
  }
  function clearSaved() { try { localStorage.removeItem(KEY); } catch (e) { /* nothing saved */ } }
  function clock(iso) { return iso ? new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : ''; }
  /* A quiet line under the progress bar, so people know their spot is kept. */
  function showSaved() {
    const el = document.getElementById('saved-note');
    if (!el) return;
    el.textContent = idx === 0 ? '' : storageOk
      ? 'Saved on this device at ' + clock(F._savedAt).replace(/^.*?, /, '') + '. Tax ID and attachments are not saved.'
      : 'This browser is not saving your progress. Use Save a copy to finish later.';
  }

  function ctx() { return { vendorType: CFG.vendorType, tin, files: ctxFiles, agreements: CFG.agreements, insurance: CFG.insurance || null }; }

  /* ---------- fields ---------- */
  function errId(id) { return id + '-err'; }
  function field(id, label, path, opts) {
    const o = opts || {};
    const attrs = { id, name: id, type: o.type || 'text', autocomplete: o.autocomplete || 'off', inputmode: o.inputmode, maxlength: o.max,
      'aria-describedby': [o.hint ? id + '-hint' : null, errId(id)].filter(Boolean).join(' '), value: o.value != null ? o.value : (get(path) || '') };
    if (o.required) attrs['aria-required'] = 'true';
    const input = o.textarea ? h('textarea', attrs) : h('input', attrs);
    if (o.textarea) input.value = get(path) || '';
    input.addEventListener('input', () => (o.onInput ? o.onInput(input.value) : set(path, input.value)));
    return h('div', { class: 'field' }, h('label', { for: id }, label, o.required ? '' : h('span', { class: 'mute' }, ' (optional)')),
      o.hint ? h('span', { class: 'hint', id: id + '-hint' }, o.hint) : null, input, h('span', { class: 'err', id: errId(id) }));
  }
  function select(id, label, path, options, opts) {
    const o = opts || {};
    const sel = h('select', { id, name: id, 'aria-describedby': errId(id), 'aria-required': o.required ? 'true' : null },
      h('option', { value: '' }, 'Pick one'), Object.entries(options).map(([v, t]) => h('option', { value: v }, t)));
    sel.value = get(path) || '';
    sel.addEventListener('change', () => { set(path, sel.value); if (o.rerender) render(); });
    return h('div', { class: 'field' }, h('label', { for: id }, label), sel, h('span', { class: 'err', id: errId(id) }));
  }
  function checkbox(id, label, path, opts) {
    const o = opts || {};
    const cb = h('input', { type: 'checkbox', id, name: id, checked: !!get(path), 'aria-describedby': errId(id) });
    cb.addEventListener('change', () => { set(path, cb.checked); if (o.rerender) render(); });
    return h('div', {}, h('label', { class: 'check', for: id }, cb, h('span', {}, label)), h('span', { class: 'err', id: errId(id) }));
  }
  function radios(name, legend, path, options, opts) {
    const o = opts || {};
    return h('fieldset', { id: name, 'aria-describedby': errId(name) }, h('legend', {}, legend),
      h('div', { class: 'radio-row' }, Object.entries(options).map(([v, t]) => {
        const r = h('input', { type: 'radio', name, value: v, checked: get(path) === v, id: name + '-' + v });
        r.addEventListener('change', () => { set(path, v); if (o.rerender) render(); });
        return h('label', { for: name + '-' + v }, r, t);
      })), h('span', { class: 'err', id: errId(name) }));
  }
  function fileInput(id, label, key, hint) {
    const status = h('span', { class: 'file-ok', id: id + '-status', 'aria-live': 'polite' }, ctxFiles[key] ? 'Attached: ' + ctxFiles[key].name : '');
    const input = h('input', { type: 'file', id, accept: FILE_TYPES, 'aria-describedby': id + '-hint ' + errId(id) });
    input.addEventListener('change', async () => {
      const f = input.files && input.files[0];
      const err = document.getElementById(errId(id));
      err.textContent = '';
      if (!f) return;
      if (f.size > MAX_FILE) { err.textContent = 'That file is over 10 MB. Try a smaller scan or photo.'; input.value = ''; return; }
      status.textContent = 'Attaching...';
      const small = await shrinkPhoto(f);
      ctxFiles[key] = small || { name: f.name, type: f.type, data: new Uint8Array(await f.arrayBuffer()) };
      status.textContent = 'Attached: ' + ctxFiles[key].name + (small ? ' (made smaller: ' + mb(f.size) + ' to ' + mb(small.data.length) + ')' : '');
    });
    return h('div', { class: 'field' }, h('label', { for: id }, label),
      h('span', { class: 'hint', id: id + '-hint' }, hint || 'PDF or photo, up to 10 MB. Attachments are not saved if you leave this page.'),
      input, status, h('span', { class: 'err', id: errId(id) }));
  }

  /* ---------- contacts: reuse an earlier person, or not applicable ---------- */
  function contactLabel(id) { const r = V.contactRoles(CFG.vendorType).find(x => x.id === id); return r ? r.label : id; }
  function contactOf(id) { return ((F.contacts || {})[id]) || {}; }
  /* Earlier roles someone can copy: Main contact always, others once they have their own name. */
  function whoOptions(r, earlier) {
    const c = contactOf(r.id);
    const opts = [['other', 'Someone else']];
    for (const e of earlier) {
      const ec = contactOf(e.id);
      const own = e.id === 'primary' || (!ec.sameAs && !ec.na && String(ec.name || '').trim());
      if (own || c.sameAs === e.id) opts.push(['same:' + e.id, 'Same as ' + e.label]);
    }
    if (V.contactNaAllowed(r.id)) opts.push(['na', 'Not applicable']);
    return opts;
  }
  function whoValue(id) { const c = contactOf(id); return c.na && V.contactNaAllowed(id) ? 'na' : c.sameAs ? 'same:' + c.sameAs : 'other'; }
  function usingText(id) {
    const c = contactOf(id);
    const res = V.resolveContact(id, F.contacts, V.contactRoles(CFG.vendorType));
    const who = 'Using ' + contactLabel(c.sameAs);
    if (!res.contact) return who + '. Pick Someone else instead.';
    const parts = [res.contact.name, res.contact.phone].map(x => String(x || '').trim()).filter(Boolean);
    return parts.length ? who + ': ' + parts.join(', ') : who + '. Fill in ' + contactLabel(res.id) + ' first.';
  }
  /* Typing in one card updates the "Using" lines and the Same as choices in the others, without a redraw. */
  function refreshContacts() {
    const roles = V.contactRoles(CFG.vendorType);
    roles.forEach((r, i) => {
      const sel = document.getElementById('c-' + r.id + '-who');
      if (sel && document.activeElement !== sel) {
        const v = sel.value;
        sel.replaceChildren(...whoOptions(r, roles.slice(0, i)).map(([val, t]) => h('option', { value: val }, t)));
        sel.value = v;
      }
      const line = document.getElementById('c-' + r.id + '-using');
      if (line) line.textContent = usingText(r.id);
    });
  }
  function contactCard(r, earlier) {
    const base = 'contacts.' + r.id + '.';
    const f = (key, label, opts) => field('c-' + r.id + '-' + key, label, base + key,
      Object.assign({ onInput: v => { set(base + key, v); refreshContacts(); } }, opts));
    const personFields = () => [
      f('name', 'Name', { required: true, autocomplete: r.id === 'primary' ? 'name' : 'off', max: 120 }),
      f('phone', 'Phone', { required: true, type: 'tel', autocomplete: r.id === 'primary' ? 'tel' : 'off', max: 30 }),
      f('email', 'Email', { required: r.id === 'primary', type: 'email', autocomplete: r.id === 'primary' ? 'email' : 'off', max: 200 })];
    if (r.id === 'primary') return h('div', { class: 'card' }, h('h2', { style: 'margin-top:0' }, 'Main contact (usually the owner)'), personFields());
    const id = 'c-' + r.id + '-who';
    const sel = h('select', { id, name: id, 'aria-describedby': errId(id) },
      whoOptions(r, earlier).map(([v, t]) => h('option', { value: v }, t)));
    const choice = whoValue(r.id);
    sel.value = choice;
    sel.addEventListener('change', () => {
      const c = Object.assign({}, contactOf(r.id));
      delete c.sameAs; delete c.na;
      if (sel.value.startsWith('same:')) c.sameAs = sel.value.slice(5);
      else if (sel.value === 'na') c.na = true;
      F.contacts = F.contacts || {}; F.contacts[r.id] = c;
      save(); render();
    });
    const titleId = 'c-' + r.id + '-title';
    return h('div', { class: 'card', role: 'group', 'aria-labelledby': titleId },
      h('h2', { style: 'margin-top:0', id: titleId }, r.label),
      h('div', { class: 'field' }, h('label', { for: id }, 'Who is it?'), sel, h('span', { class: 'err', id: errId(id) })),
      choice === 'other' ? personFields()
        : choice === 'na' ? field('c-' + r.id + '-na-reason', 'Why does it not apply?', base + 'naReason',
          { required: true, max: 300, hint: 'One short line, like: we do no work on site.' })
        : h('p', { id: 'c-' + r.id + '-using', class: 'using' }, usingText(r.id)));
  }

  /* ---------- skipped and unfinished steps ---------- */
  /* Drop skip notes for steps that now pass their checks. */
  function syncSkipped() {
    const sk = F.skipped || {};
    let changed = false;
    for (const st of Object.keys(sk)) if (!V.checkStep(st, F, ctx()).length) { delete sk[st]; changed = true; }
    if (changed) save();
  }
  function unfinished() { return V.unfinishedSteps(F, ctx()); }
  function whyUnfinished(st) {
    const why = [];
    const sk = (F.skipped || {})[st];
    if (sk) why.push('Skipped: ' + trimDot(sk.reason) + '.');
    if (st === 'tax') why.push('Your tax ID number and attached files are never saved on this device. If you came back later, add them again.');
    if (!why.length) why.push('Not finished yet.');
    return why.join(' ');
  }
  /* A list of steps to finish, each with a button that jumps to it. */
  function finishList(list, intro) {
    return h('div', { class: 'banner warn', id: 'unfinished' },
      h('p', {}, h('b', {}, intro)),
      h('ul', { class: 'todo' }, list.map(st => h('li', {},
        h('span', { class: 'todo-name' }, V.STEP_LABEL[st]), h('span', { class: 'small todo-why' }, whyUnfinished(st)),
        h('button', { class: 'btn', type: 'button', id: 'finish-' + st, onclick: () => go(steps.indexOf(st)) }, 'Finish ' + V.STEP_LABEL[st])))));
  }
  function trimDot(t) { return String(t || '').replace(/[.\s]+$/, ''); }
  function skipCount() { return Object.keys(F.skipped || {}).length; }
  /* Big phone photos are redrawn as a JPEG no wider than 2000 pixels, so the file fits in an email.
     PDFs and anything the browser can't draw are left as they are. */
  const SHRINK_OVER = 1.5 * 1024 * 1024;
  async function shrinkPhoto(f) {
    if (!/^image\/(jpeg|png|heic|heif|webp)$/i.test(f.type || '') || f.size <= SHRINK_OVER || typeof createImageBitmap !== 'function') return null;
    try {
      const img = await createImageBitmap(f);
      const scale = Math.min(1, 2000 / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
      const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
      const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.82));
      if (!blob || blob.size >= f.size) return null;
      return { name: f.name.replace(/\.[a-z0-9]+$/i, '') + '.jpg', type: 'image/jpeg', data: new Uint8Array(await blob.arrayBuffer()) };
    } catch (e) { return null; }
  }
  function mb(n) { return (n / (1024 * 1024)).toFixed(1) + ' MB'; }
  /* The attachments that go in the file, with the role each one has. */
  function includedFiles() {
    const t = F.tax || {}, out = [];
    for (const [role, f] of Object.entries(ctxFiles)) {
      if (role === 'w9' && t.foreign) continue;
      if (role === 'w8' && !t.foreign) continue;
      if (role === 'signed' && !(F.sign || {}).paper) continue;
      if (/^proof-/.test(role) && !((((F.insurance || {}).notes || {})[role.slice(6)]) || {}).open) continue;
      if ((role === 'coi' || role === 'endorsements' || /^proof-/.test(role)) && !CFG.insurance) continue;
      out.push([role, f]);
    }
    return out;
  }
  const ROLE_LABEL = { w9: 'Signed W-9', w8: 'Signed W-8BEN-E', signed: 'Signed page', coi: 'Certificate of insurance', endorsements: 'Endorsements' };
  function roleLabel(role) { return ROLE_LABEL[role] || (/^proof-/.test(role) ? 'Proof for your insurance note' : role); }

  /* ---------- steps ---------- */
  const STEP = {
    welcome() {
      const need = ['Signed W-9 (PDF or photo). Foreign vendors: W-8BEN-E.', 'Your bank name and the last 4 digits of the account. Never the full number.',
        'Names and phone numbers for your contacts'];
      if (CFG.agreements.length) need.push('Time to read ' + CFG.agreements.length + ' agreement' + (CFG.agreements.length > 1 ? 's' : ''));
      if (resume) return [
        h('h1', { id: 'step-title', tabindex: '-1' }, 'Welcome back, ' + CFG.vendorName),
        h('div', { class: 'banner info', id: 'resume' }, h('p', {}, h('b', {}, 'Your answers are saved on this device.')),
          h('p', { style: 'margin:0' }, 'You stopped at step ' + (resume.step + 1) + ' of ' + steps.length + ', ' + V.STEP_LABEL[steps[resume.step]] + '.' + (resume.at ? ' Last saved ' + clock(resume.at) + '.' : ''))),
        h('div', { class: 'banner warn' }, 'Two things are never saved, to keep them off shared devices: your tax ID number and your attached files. You add them again before you download.'),
        h('button', { class: 'btn', type: 'button', id: 'start-over', onclick: () => {
          if (!window.confirm('Erase your saved answers on this device and start over?')) return;
          clearSaved(); F = blank(); resume = null; render();
        } }, 'Start over and erase my answers'),
        h('p', { class: 'small mute' }, 'Switching devices? Use Save a copy at the bottom of any step. It downloads a small file you can open on another computer. It never holds your tax ID.'),
        h('p', { class: 'small mute' }, 'Saved answers erase themselves after you download the finished file.')
      ];
      return [
        h('h1', { id: 'step-title', tabindex: '-1' }, 'Welcome, ' + CFG.vendorName),
        h('p', {}, 'Thanks for working with ' + CFG.company.name + '. Take your time; you can stop and pick up where you left off.'),
        h('h2', {}, 'Have these ready'), h('ul', { class: 'need' }, need.map(n => h('li', {}, n))),
        h('div', { class: 'banner info' },
          h('p', {}, 'Nothing is sent anywhere. At the end you download one locked file and send it to ', h('b', {}, CFG.company.contactEmail || CFG.company.name), '.'),
          h('p', { style: 'margin:0' }, 'You will need a passphrase to lock the file. Call ', h('b', {}, CFG.company.name), CFG.company.contactPhone ? [' at ', h('b', {}, CFG.company.contactPhone)] : '', ' to get it.')),
        h('p', { class: 'small mute' }, 'Progress saves on this device. Your tax ID number is never saved; you retype it if you come back. Saved progress is erased after you download the file.'),
        loadCopyControl()
      ];
    },
    business() {
      return [
        h('h1', { id: 'step-title', tabindex: '-1' }, 'Your business'),
        field('legalName', 'Legal name, as on your tax return', 'business.legalName', { required: true, autocomplete: 'organization', max: 160 }),
        field('dba', 'Doing business as (DBA)', 'business.dba', { max: 160 }),
        select('entityType', 'Business type', 'business.entityType', V.ENTITY, { required: true }),
        field('stateOfFormation', 'State where formed (2 letters)', 'business.stateOfFormation', { max: 2, autocomplete: 'address-level1' }),
        field('yearsInBusiness', 'Years in business', 'business.yearsInBusiness', { inputmode: 'numeric', max: 3 }),
        field('employees', 'Number of employees', 'business.employees', { inputmode: 'numeric', max: 6 }),
        field('website', 'Website', 'business.website', { autocomplete: 'url', max: 200 }),
        field('physicalAddress', 'Physical address', 'business.physicalAddress', { required: true, textarea: true, autocomplete: 'street-address' }),
        field('mailingAddress', 'Mailing address, if different', 'business.mailingAddress', { textarea: true }),
        checkbox('remitSame', 'Send payments to the physical address', 'business.remitSame', { rerender: true }),
        get('business.remitSame') ? null : field('remitAddress', 'Remit-to address for payments', 'business.remitAddress', { required: true, textarea: true })
      ];
    },
    contacts() {
      const roles = V.contactRoles(CFG.vendorType);
      return [
        h('h1', { id: 'step-title', tabindex: '-1' }, 'Contacts'),
        h('p', { class: 'mute' }, 'The same person can fill more than one role. Fill in the main contact, then pick them for the other roles.'),
        roles.map((r, i) => contactCard(r, roles.slice(0, i)))
      ];
    },
    tax() {
      const foreign = !!get('tax.foreign');
      return [
        h('h1', { id: 'step-title', tabindex: '-1' }, 'Tax (W-9)'),
        h('p', {}, 'Download the official form from the IRS, fill it in, sign it, and attach it here: ',
          h('a', { href: 'https://www.irs.gov/pub/irs-pdf/fw9.pdf', target: '_blank', rel: 'noopener noreferrer' }, 'Form W-9 (irs.gov)'), '.'),
        checkbox('foreign', 'We are a foreign business (not a U.S. person). We attach a W-8BEN-E instead.', 'tax.foreign', { rerender: true }),
        foreign ? [
          h('p', {}, h('a', { href: 'https://www.irs.gov/pub/irs-pdf/fw8bene.pdf', target: '_blank', rel: 'noopener noreferrer' }, 'Form W-8BEN-E (irs.gov)')),
          fileInput('w8-file', 'Signed W-8BEN-E', 'w8')
        ] : [
          field('nameOnReturn', 'Name on line 1 of your W-9', 'tax.nameOnReturn', { required: true, max: 160 }),
          select('classification', 'Federal tax classification (W-9 line 3a)', 'tax.classification', {
            individual: 'Individual or sole proprietor', 'c-corp': 'C corporation', 's-corp': 'S corporation', partnership: 'Partnership',
            trust: 'Trust or estate', llc: 'LLC', other: 'Other' }, { required: true }),
          radios('tinType', 'Tax ID type', 'tax.tinType', { ein: 'EIN', ssn: 'SSN' }),
          field('tin', 'Tax ID number', 'tin', { required: true, type: 'password', inputmode: 'numeric', max: 11, value: tin,
            hint: 'Checked here for format only, then only the last 4 digits go in the file. The full number stays on your signed W-9. Never saved on this device.',
            onInput: v => { tin = v; } }),
          select('w9Revision', 'Revision printed on the W-9 you signed', 'tax.w9Revision', { 'March 2024': 'Rev. March 2024', other: 'Other or not sure' }),
          fileInput('w9-file', 'Signed W-9', 'w9')
        ]
      ];
    },
    payment() {
      const m = get('payment.method');
      return [
        h('h1', { id: 'step-title', tabindex: '-1' }, 'Payment'),
        radios('method', 'How do you want to be paid?', 'payment.method', { ach: 'ACH (bank transfer)', check: 'Check', wire: 'Wire', card: 'Card' }, { rerender: true }),
        m === 'ach' || m === 'wire' ? [
          field('bankName', 'Bank name', 'payment.bankName', { required: true, max: 120 }),
          field('last4', 'Last 4 digits of the account number', 'payment.last4', { required: true, inputmode: 'numeric', max: 4 })
        ] : null,
        h('div', { class: 'banner info' }, CFG.company.name + ' gets your full banking details through a secure channel and confirms them with you by phone. Never put a full account number in this form or in email.')
      ];
    },
    insurance() {
      const co = CFG.company.name;
      const lines = V.insuranceLines(CFG.insurance);
      if (!F.insurance) F.insurance = { notes: {} };
      if (!F.insurance.notes) F.insurance.notes = {};
      const notes = F.insurance.notes;
      const anyOpen = lines.some(l => (notes[l.id] || {}).open);
      return [
        h('h1', { id: 'step-title', tabindex: '-1' }, 'Insurance'),
        h('p', {}, 'Attach your certificate of insurance (COI) and endorsements. Your insurance agent can send them, often the same day.'),
        fileInput('coi-file', 'Certificate of insurance (COI)', 'coi'),
        fileInput('endorsements-file', 'Endorsements, if they are a separate file', 'endorsements', 'Optional. PDF or photo, up to 10 MB.'),
        h('h2', {}, 'What ' + co + ' asks for'),
        lines.map(l => {
          const n = notes[l.id] || {};
          const card = h('div', { class: 'card cover', 'data-line': l.id },
            h('h3', { class: 'cover-h' }, l.label),
            h('p', { class: 'small mute', style: 'margin:0 0 6px' }, (l.limits.length ? 'Asks for ' + l.limits.join(', ') : 'Asks for this coverage') + (l.when ? ', if ' + l.when : '') + '.'));
          if (!n.open) {
            card.append(h('button', { class: 'btn link', type: 'button', id: 'note-' + l.id + '-open', onclick: () => { notes[l.id] = Object.assign({}, n, { open: true }); save(); render(); } },
              'Different from what we asked for? Add a note'));
            return card;
          }
          const reason = h('fieldset', { id: 'note-' + l.id + '-reason', 'aria-describedby': errId('note-' + l.id + '-reason') },
            h('legend', {}, 'Different from what we asked for? Add a note.'),
            Object.entries(V.NOTE_REASON).map(([v, t]) => {
              const r = h('input', { type: 'radio', name: 'note-' + l.id + '-reason', value: v, id: 'note-' + l.id + '-' + v, checked: n.reason === v });
              r.addEventListener('change', () => { notes[l.id].reason = v; save(); });
              return h('label', { class: 'check', for: 'note-' + l.id + '-' + v }, r, h('span', {}, v === 'waived' ? co + ' already waived it' : t));
            }), h('span', { class: 'err', id: errId('note-' + l.id + '-reason') }));
          card.append(reason,
            field('note-' + l.id + '-explain', 'Explain', 'insurance.notes.' + l.id + '.explain', { required: true, textarea: true, max: 500 }),
            fileInput('proof-' + l.id + '-file', 'Proof, like an exemption form or a signed waiver', 'proof-' + l.id, 'Optional. PDF or photo, up to 10 MB.'),
            h('button', { class: 'btn link', type: 'button', id: 'note-' + l.id + '-remove', onclick: () => { delete notes[l.id]; delete ctxFiles['proof-' + l.id]; save(); render(); } }, 'Remove this note'));
          return card;
        }),
        anyOpen ? h('div', { class: 'banner info', id: 'note-thanks' }, 'Thanks for letting us know. ' + co + ' will read your note and follow up if needed.') : null
      ];
    },
    agreements() {
      if (!CFG.agreements.length) return [h('h1', { id: 'step-title', tabindex: '-1' }, 'Agreements'), h('p', {}, CFG.company.name + ' has no agreements for you to read. Go on to the next step.')];
      return [
        h('h1', { id: 'step-title', tabindex: '-1' }, 'Agreements'),
        h('p', {}, 'Read each document. Check the box under each one you agree to. The file you send records which version you read.'),
        CFG.agreements.map(a => h('div', { class: 'agree' },
          h('h2', { style: 'margin-top:0' }, a.name, h('span', { class: 'small mute' }, ' (version ' + a.version + ')')),
          a.kind === 'pdf' ? h('p', {}, pdfLink(a)) : h('pre', { tabindex: '0', 'aria-label': a.name + ' text' }, a.text),
          checkbox('ag-' + a.id, 'I have read and agree to ' + a.name + '.', 'agreements.' + a.id)))
      ];
    },
    sign() {
      /* The main contact is usually the owner who signs: fill in their name when the step opens and the name is empty. */
      const mainName = String(contactOf('primary').name || '').trim();
      if (render.lastIdx !== idx && mainName && !String((F.sign || {}).name || '').trim()) set('sign.name', mainName);
      const s = F.sign || {};
      const b = F.business || {};
      syncSkipped();
      const todo = unfinished().filter(st => st !== 'sign');
      const rows = [['Business', b.legalName], ['Business type', V.ENTITY[b.entityType]], ['Main contact', ((F.contacts || {}).primary || {}).name],
        ['Tax ID', F.tax && F.tax.foreign ? 'W-8BEN-E attached' : (F.tax.tinType || '').toUpperCase() + ' ending ' + (V.checkTin(F.tax.tinType, tin).last4 || '(retype it on the Tax step)')],
        ['Payment', (F.payment.method || '').toUpperCase() + (F.payment.last4 ? ', ' + F.payment.bankName + ' ending ' + F.payment.last4 : '')],
        CFG.insurance ? ['Insurance', (ctxFiles.coi ? 'COI attached' : 'No COI') + (insuranceBlock().notes.length ? ', ' + insuranceBlock().notes.length + ' note' + (insuranceBlock().notes.length > 1 ? 's' : '') : '')] : null,
        ['Attachments', Object.values(ctxFiles).map(f => f.name).join(', ') || 'None'],
        ['Agreements', CFG.agreements.filter(a => F.agreements[a.id]).length + ' of ' + CFG.agreements.length + ' agreed']];
      const rowStep = { Business: 'business', 'Main contact': 'contacts', 'Tax ID': 'tax', Payment: 'payment', Agreements: 'agreements' };
      for (const r of rows) if (todo.includes(rowStep[r[0]])) r[1] = 'Not finished';
      return [
        h('h1', { id: 'step-title', tabindex: '-1' }, 'Review and sign'),
        todo.length ? finishList(todo, 'Finish ' + (todo.length === 1 ? 'this step' : 'these ' + todo.length + ' steps') + ' before you can download the file:') : null,
        h('div', { class: 'card' }, h('dl', { class: 'sum' }, rows.filter(Boolean).map(([k, v]) => [h('dt', {}, k), h('dd', {}, v || '')]))),
        h('button', { class: 'btn link', type: 'button', onclick: () => go(1) }, 'Go back and change something'),
        field('sign-name', 'Your full name', 'sign.name', { required: true, autocomplete: 'name', max: 120,
          hint: mainName && s.name === mainName ? 'Filled in from your main contact. Change it if someone else signs.' : null }),
        field('sign-title', 'Your title', 'sign.title', { required: true, autocomplete: 'organization-title', max: 120 }),
        checkbox('paper', 'I will sign on paper instead: print this page, sign it, and attach a photo of it.', 'sign.paper', { rerender: true }),
        s.paper ? [h('button', { class: 'btn', type: 'button', onclick: () => window.print() }, 'Print this page'), fileInput('signed-file', 'Signed page', 'signed')]
          : [checkbox('consent', 'I agree to use electronic records and signatures for this form.', 'sign.consent'),
            checkbox('intent', 'I intend my typed name to be my signature.', 'sign.intent'),
            h('p', { class: 'small mute' }, 'Your signature is dated when you download the file.')]
      ];
    },
    final() {
      const b = F.business || {}, t = F.tax || {}, p = F.payment || {}, sg = F.sign || {};
      const jump = (name) => h('button', { class: 'btn link edit', type: 'button', onclick: () => go(steps.indexOf(name)) }, 'Edit');
      const part = (title, name, lines) => h('div', { class: 'card fc', 'data-part': name },
        h('div', { class: 'fc-top' }, h('h2', { style: 'margin:0' }, title), jump(name)), lines.filter(Boolean).map(l => h('p', { style: 'margin:4px 0 0' }, l)));
      const ins = insuranceBlock();
      const files = includedFiles();
      const total = files.reduce((n, [, f]) => n + f.data.length, 0);
      const big = total > V.EMAIL_SAFE_BYTES;
      const biggest = files.slice().sort((x, y) => y[1].data.length - x[1].data.length)[0];
      const pct = Math.min(100, Math.round((total / V.EMAIL_SAFE_BYTES) * 100));
      return [
        h('h1', { id: 'step-title', tabindex: '-1' }, 'Check your final copy'),
        h('p', {}, 'This is exactly what ' + CFG.company.name + ' gets. Once you lock it, it can\'t be changed. To fix something later, you send a new file.'),
        part('Your business', 'business', [b.legalName + (b.dba ? ' (DBA ' + b.dba + ')' : ''), V.ENTITY[b.entityType], b.physicalAddress]),
        part('Contacts', 'contacts', Object.values(F.contacts || {}).map(c => [c.name, c.phone].filter(Boolean).join(', '))),
        part('Tax and payment', 'tax', [t.foreign ? 'Foreign business, W-8BEN-E attached' : (t.tinType || '').toUpperCase() + ' ending ' + (V.checkTin(t.tinType, tin).last4 || '(retype it on the Tax step)'),
          (p.method || '').toUpperCase() + (p.last4 ? ', ' + p.bankName + ' ending ' + p.last4 : '')]),
        ins ? part('Insurance', 'insurance', [(ctxFiles.coi ? 'COI attached' : 'No COI attached')].concat(ins.notes.map(n => 'Note on ' + n.label + ': ' + n.explain))) : null,
        CFG.agreements.length ? part('Agreements', 'agreements', CFG.agreements.map(a => a.name + ' v' + a.version + (F.agreements[a.id] ? ': agreed' : ': not agreed'))) : null,
        part('Signature', 'sign', [sg.name + ', ' + sg.title + (sg.paper ? ' (on paper)' : ' (typed)')]),
        h('div', { class: 'card', id: 'size-card' },
          h('h2', { style: 'margin-top:0' }, 'Attachments'),
          files.length ? h('dl', { class: 'sum' }, files.map(([role, f]) => [h('dt', {}, roleLabel(role)), h('dd', {}, f.name + ', ' + mb(f.data.length))])) : h('p', { class: 'mute' }, 'None.'),
          h('div', { class: 'bar size-bar', role: 'meter', 'aria-label': 'File size', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(pct) },
            h('span', { style: 'width:' + pct + '%;background:' + (big ? 'var(--bad)' : 'var(--ok)') })),
          big ? h('p', { class: 'err', id: 'size-note', style: 'margin-top:8px' }, 'File size ' + mb(total) + '. That may be too big to email. Make ' + roleLabel(biggest[0]).toLowerCase() + ' smaller, like a lower-resolution scan, then attach it again.')
            : h('p', { id: 'size-note', style: 'margin:8px 0 0;color:var(--ok);font-weight:600' }, 'File size ' + mb(total) + '. Small enough to email.'),
          h('p', { class: 'small mute', style: 'margin:6px 0 0' }, 'Big photos are made smaller for you when you attach them.'))
      ];
    },
    download() {
      syncSkipped();
      const todo = unfinished();
      if (todo.length) return [
        h('h1', { id: 'step-title', tabindex: '-1' }, 'Download and send'),
        h('p', {}, 'You can download the file once every step is finished.'),
        finishList(todo, 'Still to finish:')
      ];
      const pass = h('input', { type: 'text', id: 'passphrase', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', 'aria-describedby': 'passphrase-hint passphrase-err', maxlength: '16' });
      const result = h('div', { id: 'result', 'aria-live': 'polite' });
      const btn = h('button', { class: 'btn pri', type: 'button', id: 'build' }, 'Download file');
      btn.addEventListener('click', async () => {
        const err = document.getElementById('passphrase-err'); err.textContent = '';
        pass.removeAttribute('aria-invalid');
        if (!SEAL.looksValid(pass.value)) { err.textContent = 'Enter the 12-character passphrase you got by phone, like ABCD-EFGH-JKLM.'; pass.setAttribute('aria-invalid', 'true'); pass.focus(); return; }
        const gap = firstGap();
        if (gap) { go(gap.at); showErrors(gap.problems); return; }
        btn.disabled = true; btn.textContent = 'Locking the file...';
        try {
          built = await buildSubmission(pass.value);
          saveBlob(built.bytes, built.fileName);
          clearSaved();
          result.replaceChildren(h('div', { class: 'banner ok' },
            h('p', {}, h('b', {}, 'Downloaded: '), built.fileName),
            h('p', {}, 'Email it to ', h('b', {}, CFG.company.contactEmail || CFG.company.name), '. Saved progress was erased from this device.'),
            h('p', { style: 'margin:0' }, 'File check code: ', h('span', { class: 'code', id: 'check-code' }, built.checkCode), h('br'),
              h('span', { class: 'small' }, 'Read this code to ' + CFG.company.name + ' if they ask. It proves the file was not changed.'))),
            h('button', { class: 'btn', type: 'button', onclick: () => saveBlob(built.bytes, built.fileName) }, 'Download again'));
        } catch (e) {
          err.textContent = e.message;
        } finally { btn.disabled = false; btn.textContent = 'Download file'; }
      });
      return [
        h('h1', { id: 'step-title', tabindex: '-1' }, 'Download and send'),
        h('p', {}, 'Call ', h('b', {}, CFG.company.name), CFG.company.contactPhone ? [' at ', h('b', {}, CFG.company.contactPhone)] : '', ' to get the passphrase. It locks the file so only they can open it.'),
        h('div', { class: 'field' }, h('label', { for: 'passphrase' }, 'Passphrase'), h('span', { class: 'hint', id: 'passphrase-hint' }, '12 letters and numbers, like ABCD-EFGH-JKLM. Dashes are optional.'),
          pass, h('span', { class: 'err', id: 'passphrase-err' })),
        btn, result
      ];
    }
  };

  function pdfLink(a) {
    const bytes = SEAL.unb64(a.dataB64);
    const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
    return h('a', { href: url, download: V.safeName(a.name) + ' v' + a.version + '.pdf' }, 'Open ' + a.name + ' (PDF)');
  }

  function loadCopyControl() {
    const input = h('input', { type: 'file', id: 'load-copy', accept: '.json,application/json' });
    const msg = h('span', { class: 'err', id: 'load-copy-err' });
    input.addEventListener('change', async () => {
      const f = input.files && input.files[0]; if (!f) return;
      try {
        const data = JSON.parse(await f.text());
        if (data.kind !== 'vendor-intake/form-progress' || data.formId !== CFG.formId) throw new Error('That copy is from a different form.');
        F = Object.assign(blank(), data.form); delete F.tin; resume = null; idx = 1; save(); render();
      } catch (e) { msg.textContent = e.message; }
    });
    return h('details', {}, h('summary', {}, 'Continue from a saved copy'),
      h('div', { class: 'field', style: 'margin-top:8px' }, h('label', { for: 'load-copy' }, 'Saved copy (.json)'), input, msg));
  }

  /* ---------- building the submission ---------- */
  function extOf(name, type) {
    const m = /\.([a-z0-9]{2,5})$/i.exec(name || '');
    if (m) return m[1].toLowerCase();
    return { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/heic': 'heic' }[type] || 'bin';
  }
  async function buildSubmission(passphrase) {
    const todo = unfinished();
    if (todo.length) throw new Error('Finish every step before you download. Still to finish: ' + todo.map(st => V.STEP_LABEL[st]).join(', ') + '.');
    const at = new Date().toISOString();
    const t = F.tax || {};
    const tinRes = t.foreign ? { ok: true, last4: '' } : V.checkTin(t.tinType, tin);
    if (!tinRes.ok) throw new Error('Go back to the Tax step and retype your tax ID number.');
    const docs = [];
    for (const [role, f] of includedFiles()) {
      docs.push({ role, name: 'documents/' + role + '.' + extOf(f.name, f.type), originalName: f.name, data: f.data, size: f.data.length, sha256: await Z.sha256Hex(f.data) });
    }
    const shown = {};
    for (const a of CFG.agreements) shown[a.id] = await Z.sha256Hex(a.kind === 'pdf' ? SEAL.unb64(a.dataB64 || '') : Z.bytes(a.text || ''));
    const sub = {
      schemaVersion: '1.0', kind: 'vendor-intake/submission', formId: CFG.formId, formVersion: CFG.formVersion,
      configSha256: await Z.sha256Hex(Z.bytes(document.getElementById('vi-config').textContent)),
      vendorId: CFG.vendorId, vendorType: CFG.vendorType, companyName: CFG.company.name, createdAt: at,
      business: F.business, contacts: V.resolveContacts(F.contacts, CFG.vendorType),
      tax: { foreign: !!t.foreign, nameOnReturn: t.foreign ? '' : t.nameOnReturn, classification: t.foreign ? '' : t.classification,
        tinType: t.foreign ? '' : t.tinType, tinLast4: tinRes.last4, w9Revision: t.foreign ? '' : (t.w9Revision || '') },
      payment: { method: F.payment.method, bankName: F.payment.bankName || '', last4: F.payment.last4 || '' },
      insurance: insuranceBlock(),
      agreements: CFG.agreements.filter(a => F.agreements[a.id]).map(a => ({ id: a.id, name: a.name, version: a.version, sha256: a.sha256, shownSha256: shown[a.id], agreedAt: at })),
      signature: { name: F.sign.name, title: F.sign.title, paper: !!F.sign.paper, consent: !!F.sign.consent, intent: !!F.sign.intent, at },
      documents: docs.map(d => ({ role: d.role, file: d.name, originalName: d.originalName, size: d.size, sha256: d.sha256 }))
    };
    const subText = JSON.stringify(sub, null, 2);
    const summary = summaryHtml(sub);
    const files = [{ name: 'submission.json', data: subText }, { name: 'summary.html', data: summary }].concat(docs.map(d => ({ name: d.name, data: d.data })));
    const manifest = { schemaVersion: '1.0', kind: 'vendor-intake/manifest', vendorId: CFG.vendorId, createdAt: at, files: [] };
    for (const f of files) { const b = Z.bytes(f.data); manifest.files.push({ name: f.name, size: b.length, sha256: await Z.sha256Hex(b) }); }
    const manText = JSON.stringify(manifest, null, 2);
    const code = Z.checkCode(await Z.sha256Hex(manText));
    const zipped = Z.zip(files.concat({ name: 'manifest.json', data: manText }));
    const bytes = await SEAL.seal(zipped, passphrase, { vendorId: CFG.vendorId, formId: CFG.formId, createdAt: at });
    const fileName = CFG.vendorId + ' ' + V.safeName(F.business.legalName || CFG.vendorName, 50) + ' submission.visub';
    return { bytes, fileName, checkCode: code };
  }

  /* What was asked and the vendor's notes. The reviewer checks against its own requirements, not this. */
  function insuranceBlock() {
    if (!CFG.insurance) return null;
    const lines = V.insuranceLines(CFG.insurance);
    const notes = (F.insurance || {}).notes || {};
    return { groupId: CFG.insurance.groupId || null, asked: lines.map(l => l.id),
      notes: lines.filter(l => (notes[l.id] || {}).open).map(l => ({ line: l.id, label: l.label, reason: notes[l.id].reason, explain: String(notes[l.id].explain || '').trim() })) };
  }

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
  function summaryHtml(sub) {
    const b = sub.business || {};
    const rows = [['Vendor ID', sub.vendorId], ['Legal name', b.legalName], ['DBA', b.dba], ['Business type', V.ENTITY[b.entityType]], ['State formed', b.stateOfFormation],
      ['Physical address', b.physicalAddress], ['Remit-to', b.remitSame ? 'Same as physical' : b.remitAddress], ['Tax ID', sub.tax.foreign ? 'Foreign: W-8BEN-E' : sub.tax.tinType.toUpperCase() + ' ending ' + sub.tax.tinLast4],
      ['Payment', sub.payment.method + (sub.payment.last4 ? ', ' + sub.payment.bankName + ' ending ' + sub.payment.last4 : '')],
      ['Agreements', sub.agreements.map(a => a.name + ' v' + a.version).join('; ')], ['Signed', sub.signature.name + ', ' + sub.signature.title + ', ' + sub.signature.at + (sub.signature.paper ? ' (on paper, attached)' : ' (typed signature)')]];
    if (sub.insurance) for (const n of sub.insurance.notes || []) rows.push(['Insurance note: ' + n.label, (V.NOTE_REASON[n.reason] || 'Other') + '. ' + n.explain]);
    const label = id => (V.contactRoles(sub.vendorType).find(r => r.id === id) || { label: id }).label;
    for (const [id, c] of Object.entries(sub.contacts || {})) {
      const person = [c.name, c.phone, c.email].filter(Boolean).join(', ');
      rows.push(['Contact: ' + id, c.na ? 'N/A: ' + (c.naReason || '') : c.sameAs ? 'Same as ' + label(c.sameAs) + ': ' + person : person]);
    }
    return '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'"><title>Vendor submission ' + esc(sub.vendorId) + '</title>' +
      '<style>body{font:14px/1.5 system-ui,sans-serif;color:#1c2733;max-width:760px;margin:24px auto;padding:0 16px}th,td{text-align:left;vertical-align:top;padding:6px 8px;border-bottom:1px solid #d5dbe1}th{width:32%;color:#4f5b67}<\/style></head><body>' +
      '<h1>Vendor submission for ' + esc(sub.companyName) + '</h1><p>Made with Vendor Intake. Printable copy of what the vendor sent.</p><table>' +
      rows.map(([k, v]) => '<tr><th>' + esc(k) + '</th><td>' + esc(v) + '</td></tr>').join('') + '</table></body></html>';
  }

  function saveBlob(bytes, name) {
    const url = URL.createObjectURL(new Blob([bytes], { type: 'application/octet-stream' }));
    const a = h('a', { href: url, download: name, style: 'display:none' });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  function saveCopy() {
    const copy = { kind: 'vendor-intake/form-progress', formId: CFG.formId, savedAt: new Date().toISOString(), form: Object.assign({}, F) };
    delete copy.form.tin;
    saveBlob(new TextEncoder().encode(JSON.stringify(copy, null, 2)), CFG.vendorId + ' vendor form progress.json');
  }

  /* ---------- navigation, errors, focus ---------- */
  function showErrors(list, opts) {
    const box = document.getElementById('errors');
    const skip = !!(opts && opts.skip);
    for (const el of app.querySelectorAll('[aria-invalid]')) el.removeAttribute('aria-invalid');
    for (const el of app.querySelectorAll('.err')) el.textContent = '';
    if (!list.length) { box.replaceChildren(); return; }
    box.replaceChildren(h('div', { class: 'banner bad', role: 'alert' }, h('b', {}, 'Fix ' + (list.length === 1 ? 'this' : 'these ' + list.length) + ' before you go on:'),
      h('ul', {}, list.map(e => h('li', {}, h('a', { href: '#' + e.field, onclick: ev => { ev.preventDefault(); const t = document.getElementById(e.field); if (t) (t.querySelector('input') || t).focus(); } }, e.message)))),
      skip ? h('p', { style: 'margin:8px 0 0' }, h('a', { href: '#skip-reason', onclick: ev => { ev.preventDefault(); document.getElementById('skip-reason').focus(); } }, 'Can\'t finish this now? Skip it for now.')) : null));
    if (skip && !document.getElementById('skip-box')) app.append(skipBox());
    for (const e of list) {
      const el = document.getElementById(e.field);
      if (el) el.setAttribute('aria-invalid', 'true');
      const m = document.getElementById(errId(e.field));
      if (m) m.textContent = e.message;
    }
    box.focus();
  }
  // Files and the tax ID live only in memory, so a resumed form can reach the last step without them.
  // Check every earlier step again before building the file.
  function firstGap() {
    for (let i = 0; i < steps.length - 1; i++) {
      const problems = V.checkStep(steps[i], F, ctx());
      if (problems.length) return { at: i, problems };
    }
    return null;
  }
  function go(to) { idx = to; save(); render(); }
  function next() {
    const step = steps[idx];
    const problems = V.checkStep(step, F, ctx());
    if (problems.length) return showErrors(problems, { skip: V.canSkip(step) });
    if (F.skipped && F.skipped[step]) delete F.skipped[step];
    go(idx + 1);
  }
  /* Move on without finishing. The reason is kept on this device only and never goes in the file. */
  function skipBox() {
    const step = steps[idx];
    const prev = (F.skipped || {})[step];
    const reason = h('input', { type: 'text', id: 'skip-reason', name: 'skip-reason', autocomplete: 'off', maxlength: '200', 'aria-required': 'true',
      'aria-describedby': 'skip-reason-hint skip-reason-err', value: prev ? prev.reason : '' });
    const btn = h('button', { class: 'btn', type: 'button', id: 'skip-btn' }, 'Skip for now');
    btn.addEventListener('click', () => {
      const err = document.getElementById('skip-reason-err');
      const r = reason.value.trim();
      if (!r) { err.textContent = 'Say why you are skipping this step.'; reason.setAttribute('aria-invalid', 'true'); reason.focus(); return; }
      F.skipped = F.skipped || {};
      F.skipped[step] = { reason: r, at: new Date().toISOString() };
      go(idx + 1);
    });
    return h('div', { class: 'card', id: 'skip-box', role: 'group', 'aria-labelledby': 'skip-title' },
      h('h2', { id: 'skip-title', style: 'margin-top:0' }, 'Can\'t finish this now?'),
      h('p', {}, 'Skip it and come back later. You need to finish every step before you can download the file.'),
      h('div', { class: 'field' }, h('label', { for: 'skip-reason' }, 'Why are you skipping it?'),
        h('span', { class: 'hint', id: 'skip-reason-hint' }, 'A few words for yourself, like: waiting on the signed W-9.'),
        reason, h('span', { class: 'err', id: 'skip-reason-err' })),
      btn);
  }
  function render() {
    const step = steps[idx];
    const keep = render.lastIdx === idx && document.activeElement ? document.activeElement.id : '';
    document.getElementById('errors').replaceChildren();
    document.getElementById('progress').replaceChildren(
      h('span', { class: 'lbl' }, 'Step ' + (idx + 1) + ' of ' + steps.length + ': ' + V.STEP_LABEL[step]),
      h('div', { class: 'bar', role: 'progressbar', 'aria-label': 'Form progress', 'aria-valuemin': '1', 'aria-valuemax': String(steps.length), 'aria-valuenow': String(idx + 1) },
        h('span', { style: 'width:' + Math.round(((idx + 1) / steps.length) * 100) + '%' })),
      h('span', { class: 'small mute saved', id: 'saved-note' }),
      skipCount() && idx > 0 ? h('span', { class: 'small to-finish', id: 'to-finish' }, skipCount() + (skipCount() === 1 ? ' step' : ' steps') + ' to finish') : '');
    app.replaceChildren(...STEP[step]().flat(3).filter(Boolean));
    const sk = (F.skipped || {})[step];
    if (sk && V.canSkip(step)) {
      const title = document.getElementById('step-title');
      if (title) title.after(h('div', { class: 'banner warn', id: 'skipped-note' }, 'You skipped this step: ' + trimDot(sk.reason) + '. Finish it to download the file.'));
    }
    app.dataset.step = step;   /* help.js adds the step's ? button */
    const nav = document.getElementById('nav');
    nav.replaceChildren(...[
      idx > 0 ? h('button', { class: 'btn', type: 'button', id: 'back', onclick: () => go(idx - 1) }, 'Back') : h('span'),
      idx === 0 && resume ? h('button', { class: 'btn pri', type: 'button', id: 'next', onclick: () => { const to = resume.step; resume = null; go(to); } }, 'Continue where I left off')
        : idx < steps.length - 1 ? h('button', { class: 'btn pri', type: 'button', id: 'next', onclick: next }, idx === 0 ? 'Start' : step === 'final' ? 'Looks right. Lock and download' : 'Next') : h('span')].filter(Boolean));
    document.getElementById('nav-extra').replaceChildren(
      idx > 0 && idx < steps.length - 1 ? h('button', { class: 'btn link', type: 'button', id: 'save-copy', onclick: saveCopy }, 'Save a copy to finish later') : '');
    showSaved();
    /* Focus moves to the heading only when the step changes, not when a choice redraws the step. */
    const title = document.getElementById('step-title');
    if (title && render.lastIdx != null && render.lastIdx !== idx) title.focus();
    else if (keep && document.getElementById(keep)) document.getElementById(keep).focus();
    render.lastIdx = idx;
    document.dispatchEvent(new CustomEvent('vi:step', { detail: step }));
  }
  render();
})();
