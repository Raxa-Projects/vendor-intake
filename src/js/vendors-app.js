/* Vendor Intake reviewer app, build step 2 slice 2: vendor screens.
   Home (four folders), Invite, Import, vendor file, agreements, register, demo vendors.
   app.js calls window.VIScreens(api) once and routes to the screens returned here.
   COI check: one certificate against the vendor type's requirements, and the named insured against the W-9.
   No renewal tracking or register coverage columns yet: that waits on review fix 10. */
window.VIScreens = function (api) {
  'use strict';
  const { state, h, chip, render, me, setMe, fmtDate, show, flash, TYPE_LABEL } = api;
  const R = window.VIRules, S = window.VIStore, V = window.VIVendor, Z = window.VIZip, SEAL = window.VISeal, X = window.VIXlsx, C = window.VICoi;
  const FORM = JSON.parse(document.getElementById('form-template').textContent);
  const FORM_VERSION = (document.querySelector('meta[name=generator]') || {}).content || 'Vendor Intake';

  /* ---------- small helpers ---------- */
  function nowIso() { return new Date().toISOString(); }
  function person() { const p = me(); return { name: p.name, title: p.title, role: p.role || 'reviewer', device: p.device }; }
  function by() { const p = person(); return { name: p.name, title: p.title }; }
  function needName() {
    const p = person();
    return p.name && p.title ? null : h('div', { class: 'banner warn' }, 'Add your name and title in Settings first. They go on every record you make.');
  }
  function saveBlob(bytes, name, type) {
    const url = URL.createObjectURL(new Blob([bytes], { type: type || 'application/octet-stream' }));
    const a = h('a', { href: url, download: name, style: 'display:none' });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  function backLink(label) { return h('button', { class: 'btn', onclick: () => leaveVendor(() => show('home')) }, label || 'Back to vendors'); }
  /* Which tier fits: the picked tier's note, plus every tier side by side with the tie-breaker rules. */
  function tierGuide(select, groups, idBase) {
    const tiered = groups.filter(g => g.tier);
    const box = h('div', { class: 'tier-guide', id: idBase });
    if (!tiered.length) return box;
    /* The table shows every tier of this vendor type, also ones not set up yet, so a high-hazard vendor is never squeezed into a lower tier. */
    const all = ((state.req && state.req.groups) || []).filter(g => g.tier && g.vendorType === tiered[0].vendorType);
    const open = g => tiered.some(x => x.id === g.id);
    if (all.length < 2) return box;
    const sample = (state.sampleReq && state.sampleReq.groups) || [];
    const fits = g => C.whoFits(g, sample);
    const note = h('div', { id: idBase + '-note' });
    const anySample = all.some(g => (fits(g) || {}).fromSample);
    const compare = h('details', { id: idBase + '-compare' }, h('summary', {}, 'Compare tiers'),
      h('div', { class: 'tiers' }, all.map(g => { const f = fits(g) || {};
        return h('div', { class: 'tier' + (open(g) ? '' : ' off'), 'data-tier': g.id },
          h('div', { class: 'tier-name' }, g.label.replace(/^Service provider, /, '')),
          h('div', {}, f.summary || ''),
          f.examples && f.examples.length ? h('div', { class: 'small mute' }, 'For example: ' + f.examples.join(', ') + '.') : null,
          open(g) ? null : h('div', { class: 'small warnnote' }, g.status === 'not-required'
            ? 'Your company set this tier aside: ' + (g.notRequiredReason || 'no reason given') + ' Ask your risk person before you invite this vendor.'
            : 'Not set up yet. Ask your risk person before you invite this vendor.')); })),
      h('ul', { class: 'small' }, C.TIER_RULES.map(r => h('li', {}, r))),
      anySample ? h('p', { class: 'small mute' }, 'Sample wording. Edit it in your insurance requirements file to fit your operations. General information, not legal or insurance advice.') : null);
    const update = () => {
      const g = tiered.find(x => x.id === select.value), f = fits(g);
      note.replaceChildren(f ? h('p', { class: 'small' }, h('b', {}, 'Who fits: '), f.summary, f.examples && f.examples.length ? ' For example: ' + f.examples.join(', ') + '.' : '') : '');
    };
    select.addEventListener('change', update);
    update();
    box.append(note, compare);
    return box;
  }
  function err(box, text) { box.replaceChildren(h('div', { class: 'banner bad', role: 'alert' }, text)); }
  function short(iso) { return iso ? new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : ''; }

  /* ---------- loading vendors ---------- */
  async function loadVendors() {
    const list = await S.listVendors(state.root);
    const vendors = [];
    for (const v of list.vendors) {
      try {
        const { events, conflicts } = await S.readEvents(v.handle);
        const summary = V.summarize(events);
        const lock = await S.readLock(state.root, v.id);
        vendors.push(Object.assign({}, v, { summary, conflicts, lock, events }));
      } catch (e) {
        list.strays.push(v.folder + '/' + v.dirName + ' (log could not be read: ' + e.message + ')');
      }
    }
    state.list = Object.assign(list, { vendors });
    state.agreements = await S.loadAgreements(state.root);
    return state.list;
  }
  async function findVendor(id) {
    await loadVendors();
    return state.list.vendors.find(v => v.id === id) || null;
  }
  function mismatches() {
    return state.list.vendors.filter(v => V.folderFor(v.summary.status) !== v.folder && !state.list.duplicates.some(d => d.some(x => x.id === v.id)));
  }

  /* Moves the vendor folder to match its status, then rewrites vendor.json. */
  async function settle(v) {
    const want = V.folderFor(v.summary.status);
    let cur = v;
    if (v.folder !== want) cur = await S.moveVendor(state.root, v, want);
    await S.rebuildSummary(cur.handle);
    return cur;
  }

  /* ---------- home: the four folders ---------- */
  async function home() {
    const seq = state.seq;
    await loadVendors();
    if (seq !== state.seq) return;
    const L = state.list;
    const tab = state.tab || '1 New';
    const q = (state.search || '').toLowerCase();
    const counts = Object.fromEntries(S.STATUS_FOLDERS.map(f => [f, L.vendors.filter(v => v.folder === f).length]));
    const shown = L.vendors.filter(v => v.folder === tab)
      .filter(v => !q || (v.id + ' ' + v.summary.name + ' ' + ((v.summary.latest || {}).dba || '')).toLowerCase().includes(q))
      .sort((a, b) => (a.summary.updatedAt < b.summary.updatedAt ? 1 : -1));
    const search = h('input', { type: 'text', id: 'search', placeholder: 'Search name or ID', 'aria-label': 'Search vendors', value: state.search || '' });
    search.addEventListener('input', () => { state.search = search.value; renderRows(); });
    const body = h('tbody');
    function renderRows() {
      const qq = (state.search || '').toLowerCase();
      const rows = L.vendors.filter(v => v.folder === tab)
        .filter(v => !qq || (v.id + ' ' + v.summary.name).toLowerCase().includes(qq))
        .sort((a, b) => (a.summary.updatedAt < b.summary.updatedAt ? 1 : -1));
      body.replaceChildren(...(rows.length ? rows.map(vendorRow) : [h('tr', {}, h('td', { colspan: '5', class: 'mute' }, 'No vendors in ' + tab + '.'))]));
    }
    renderRows();
    void shown;

    const warnings = [];
    if (L.conflicts.length) warnings.push(h('div', { class: 'banner warn', id: 'sync-warning' }, h('b', {}, 'Sync check: '),
      L.conflicts.length + ' conflicted cop' + (L.conflicts.length === 1 ? 'y' : 'ies') + ' found. Nothing was deleted. Open each one in File Explorer and keep the right file: ', L.conflicts.join('; ')));
    for (const dup of L.duplicates) warnings.push(duplicateCard(dup));
    for (const v of mismatches()) warnings.push(h('div', { class: 'banner warn', 'data-mismatch': v.id },
      v.id + ' ' + v.summary.name + ' is in ' + v.folder + ' but its status is ' + V.STATUS_LABEL[v.summary.status] + '. Someone may have moved the folder by hand. ',
      h('button', { class: 'btn', onclick: async () => {
        const from = v.folder;
        await S.writeEvent(v.handle, { type: 'status-fixed', at: nowIso(), vendorId: v.id, by: by(), from, to: V.folderFor(v.summary.status) });
        try { await settle(v); state.msg = ['ok', v.id + ' moved back to ' + V.folderFor(v.summary.status) + '.']; }
        catch (e) { state.msg = ['bad', e.message]; }
        show('home');
      } }, 'Move it to ' + V.folderFor(v.summary.status))));
    if (L.strays.length) warnings.push(h('p', { class: 'small mute' }, 'Not vendor folders, left alone: ' + L.strays.join('; ')));

    const types = state.settings.vendorTypes;
    render(
      flash(),
      needsCard(L.vendors),
      h('div', { class: 'row desk-only', style: 'justify-content:space-between' },
        h('h1', {}, state.settings.company.name),
        h('div', { class: 'row' },
          h('button', { class: 'btn', id: 'go-import', onclick: () => show('import') }, 'Import submission'),
          h('button', { class: 'btn pri', id: 'go-invite', onclick: () => show('invite') }, 'Invite vendor'))),
      warnings,
      h('div', { class: 'card desk-only', id: 'vendors-card' },
        h('div', { class: 'row', style: 'justify-content:space-between' },
          h('div', { class: 'tabs', role: 'tablist', 'aria-label': 'Status folders' }, S.STATUS_FOLDERS.map(f =>
            h('button', { role: 'tab', 'aria-selected': f === tab ? 'true' : 'false', class: f === tab ? 'on' : '', 'data-tab': f,
              onclick: () => { state.tab = f; state.seq = (state.seq || 0) + 1; home(); } }, f, ' ', h('span', { class: 'count' }, String(counts[f]))))),
          h('div', { style: 'min-width:220px' }, search)),
        h('table', { id: 'vendors' }, h('thead', {}, h('tr', {}, h('th', {}, 'Vendor'), h('th', {}, 'Type'), h('th', {}, 'Status'), h('th', {}, 'Who has it'), h('th', {}, 'Updated'))), body),
        h('p', { class: 'small mute', style: 'margin-top:8px' }, 'The tool moves each vendor folder when its status changes. If someone drags a folder by hand, a fix-it note shows above.')),
      state.mode === 'demo' && !L.vendors.length ? h('div', { class: 'card' }, h('h3', {}, 'Demo'),
        h('p', { class: 'small mute' }, 'Add five made-up vendors to see each status. ' + (state.memoryDemo ? 'They last until you close or reload this tab.' : 'They stay in this browser only.')),
        h('button', { class: 'btn', id: 'seed', onclick: seedDemo }, 'Add sample vendors')) : null,
      h('div', { class: 'card desk-only' }, h('h3', {}, 'Records'),
        h('div', { class: 'row' },
          h('button', { class: 'btn', id: 'register', onclick: rebuildRegister }, 'Rebuild Vendor Register.xlsx'),
          h('button', { class: 'btn', onclick: () => show('agreements') }, 'Agreements (' + state.agreements.agreements.length + ')')),
        h('p', { class: 'small mute', style: 'margin-top:8px' }, 'The register is rebuilt from the vendor folders. Don\'t type in it; changes there are overwritten.')),
      h('h2', { class: 'desk-only', style: 'margin-top:18px' }, 'Insurance requirements'),
      h('div', { class: 'grid2 desk-only' }, types.map(t => {
        const gate = R.inviteGate(state.req, t);
        return h('div', { class: 'card', 'data-gate': t },
          h('h3', {}, TYPE_LABEL[t]),
          gate.open ? h('div', { class: 'banner ok' }, 'Invites unlocked.')
            : h('div', {}, h('div', { class: 'banner warn' }, 'Invites locked. ' + gate.reason),
              h('ul', { class: 'small' }, gate.waiting.map(w => h('li', {}, w)))),
          h('button', { class: 'btn', onclick: () => { state.groupId = state.req.groups.find(g => g.vendorType === t).id; show('requirements'); } }, 'Open requirements'));
      })));
  }

  /* Phones: the vendors that need someone, as big tappable cards (mockup P1). */
  function needsMe(v) {
    const s = v.summary;
    return s.status === 'submitted' || s.status === 'in-review' || (s.bank.flagged && !s.bank.approved) || V.inviteAge(s).stale;
  }
  function needsCard(all) {
    const showAll = state.needsAll === true;
    const need = all.filter(needsMe);
    const list = (showAll ? all : need).slice().sort((a, b) => (a.summary.updatedAt < b.summary.updatedAt ? 1 : -1));
    const toggle = (on, label) => h('button', { class: 'pill' + (showAll === on ? ' on' : ''), 'aria-pressed': showAll === on ? 'true' : 'false',
      id: on ? 'needs-all' : 'needs-me', onclick: () => { state.needsAll = on; state.seq = (state.seq || 0) + 1; home(); } }, label);
    return h('section', { class: 'phone-only', id: 'needs', 'aria-labelledby': 'needs-h' },
      h('h1', { id: 'needs-h' }, need.length ? need.length + (need.length === 1 ? ' vendor needs you' : ' vendors need you') : 'Nothing needs you right now'),
      h('div', { class: 'row', style: 'gap:8px;margin-bottom:12px' }, toggle(false, 'Needs me'), toggle(true, 'All')),
      list.map(v => {
        const s = v.summary;
        const gapLine = h('div', { class: 'need-gap', 'data-gaps': v.id }, quickLine(v, null));
        latestSubmission(v).then(sub => { gapLine.textContent = quickLine(v, sub); }).catch(() => {});
        return h('button', { class: 'need-card', 'data-need': v.id, onclick: () => openVendor(v.id) },
          h('span', { class: 'need-top' }, h('b', {}, s.name), chip(V.STATUS_LABEL[s.status], V.STATUS_CHIP[s.status])),
          h('span', { class: 'need-sub' }, V.TYPE_LABEL[s.type] + '. Updated ' + short(s.updatedAt) + '.'),
          s.decision && s.decision.waiting ? h('span', { class: 'need-gap' }, 'Waiting on ' + s.decision.waiting.title + ' to sign.') : gapLine);
      }),
      list.length ? null : h('p', { class: 'mute' }, showAll ? 'No vendors yet.' : 'Tap All to see every vendor.'),
      h('p', { class: 'small mute', style: 'margin-top:12px' }, 'Invite, Import and Settings are under Menu. They work best on a computer.'));
  }
  function quickLine(v, sub) {
    const imp = v.events.filter(e => e.type === 'submission-imported').pop();
    const g = V.findGaps({ summary: v.summary, submission: sub, agreements: state.agreements.agreements, now: new Date(), checks: imp && imp.formChecks });
    if (!g.length) return 'Nothing missing';
    if (g.length === 1) return g[0].text;
    return g.length + ' things missing';
  }

  function vendorRow(v) {
    const s = v.summary;
    const flags = [];
    const age = V.inviteAge(s);
    if (age.stale) flags.push(chip('Invited ' + age.days + ' days ago', 'warn'),
      h('button', { class: 'btn small-btn', 'data-reissue': v.id, onclick: () => reissue(v) }, 'Make a new form'));
    if (s.bank.flagged && !s.bank.approved) flags.push(chip('Bank change: call back', 'bad'));
    if (V.agreementsToReack(s.acknowledged, state.agreements.agreements).length) flags.push(chip('Agreement changed', 'warn'));
    if (v.conflicts.length) flags.push(chip('Sync conflict', 'warn'));
    if (s.decision && s.decision.waiting) flags.push(chip('Waiting on ' + s.decision.waiting.title, 'warn'));
    if (s.status === 'approved-exception' && s.decision && s.decision.endsOn) flags.push(chip('Exception ends ' + s.decision.endsOn, ''));
    const ls = V.lockState(v.lock, person());
    return h('tr', { 'data-vendor': v.id },
      h('td', {}, h('button', { class: 'linkish', onclick: () => openVendor(v.id) }, h('b', {}, v.id + ' ' + s.name)),
        (s.latest && s.latest.dba) ? h('div', { class: 'small mute' }, 'DBA ' + s.latest.dba) : null,
        flags.length ? h('div', { class: 'row', style: 'gap:6px;margin-top:4px' }, flags) : null),
      h('td', {}, V.TYPE_LABEL[s.type]),
      h('td', {}, chip(V.STATUS_LABEL[s.status], V.STATUS_CHIP[s.status])),
      h('td', { class: 'small' }, ls.held ? ls.name + ' is reviewing' : ls.mine ? 'You' : ''),
      h('td', { class: 'small' }, short(s.updatedAt)));
  }

  function duplicateCard(list) {
    return h('div', { class: 'banner warn', 'data-duplicate': list[0].id },
      h('p', {}, h('b', {}, list[0].id + ' is in more than one folder. '), 'Sync can do this. Pick the copy to keep. The other one goes to "_set aside" in the records folder; nothing is deleted.'),
      list.map(v => h('div', { class: 'row', style: 'margin:4px 0' }, h('span', {}, v.folder + ' / ' + v.dirName),
        h('button', { class: 'btn', onclick: async () => {
          for (const other of list) if (other !== v) await S.setAside(state.root, other);
          state.msg = ['ok', 'Kept the copy in ' + v.folder + '. The other copy is in _set aside.'];
          show('home');
        } }, 'Keep this one'))));
  }

  /* ---------- invite (mockup: Invite vendor) ---------- */
  async function invite() {
    const seq = state.seq;
    await loadVendors();
    if (seq !== state.seq) return;
    const s = state.settings;
    const open = s.vendorTypes.filter(t => R.inviteGate(state.req, t).open);
    const type = h('select', { id: 'inv-type' }, s.vendorTypes.map(t => h('option', { value: t, disabled: !open.includes(t) || null }, TYPE_LABEL[t] + (open.includes(t) ? '' : ' (requirements not decided)'))));
    if (open.length) type.value = open[0];
    const group = h('select', { id: 'inv-group' });
    const fillGroups = () => {
      const live = groupsFor(type.value);
      group.replaceChildren(...(live.length ? live.map(g => h('option', { value: g.id }, g.label)) : [h('option', { value: '' }, 'No insurance asked for this vendor type')]));
      group.disabled = live.length < 2;
    };
    const invGuide = h('div');
    const fillGuide = () => invGuide.replaceChildren(asksNote(group, groupsFor(type.value), 'inv-asks', R.inviteGate(state.req, type.value).open), tierGuide(group, groupsFor(type.value), 'inv-tier'));
    type.addEventListener('change', fillGroups);
    type.addEventListener('change', fillGuide);
    fillGroups();
    fillGuide();
    const name = h('input', { type: 'text', id: 'inv-name', maxlength: '120' });
    const email = h('input', { type: 'email', id: 'inv-email', maxlength: '200' });
    const box = h('div');
    const missing = [];
    if (!s.company.contactEmail) missing.push('an email address vendors send the file to');
    if (!s.company.contactPhone) missing.push('a phone number vendors call for the passphrase');
    render(flash(), h('div', { class: 'card', style: 'max-width:720px' },
      h('h1', {}, 'Invite a vendor'),
      h('p', { class: 'mute' }, 'This makes a vendor form for one vendor. Post it on your website or send a share link. The vendor fills it in on any device and sends back one locked file.'),
      needName(),
      missing.length ? h('div', { class: 'banner warn' }, 'Add ' + missing.join(' and ') + ' in Settings first. They show on the vendor form.') : null,
      open.length ? null : h('div', { class: 'banner warn' }, 'Accept, edit or mark not required the insurance requirements for a vendor type before you invite.'),
      box,
      h('div', { class: 'grid2' },
        h('div', { class: 'field' }, h('label', { for: 'inv-type' }, 'Vendor type'), type),
        h('div', { class: 'field' }, h('label', { for: 'inv-group' }, 'Insurance requirements'), group, invGuide),
        h('div', { class: 'field' }, h('label', { for: 'inv-name' }, 'Vendor name'), name),
        h('div', { class: 'field' }, h('label', { for: 'inv-email' }, 'Vendor email (for your records only; nothing is sent)'), email)),
      h('p', { class: 'small mute' }, state.agreements.agreements.length + ' agreement(s) go in the form. ', h('button', { class: 'linkish', onclick: () => show('agreements') }, 'Manage agreements')),
      h('div', { class: 'row' }, backLink('Cancel'),
        h('button', { class: 'btn pri', id: 'create-form', disabled: !open.length || missing.length || !person().name || null, onclick: async () => {
          if (!name.value.trim()) return err(box, 'Enter the vendor name.');
          if (email.value && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.value)) return err(box, 'That email address does not look right.');
          if (!R.inviteGate(state.req, type.value).open) return err(box, 'Requirements for this vendor type are not decided yet.');
          try { await createInvite(type.value, name.value.trim(), email.value.trim(), group.value || null); }
          catch (e) { err(box, e.message); }
        } }, 'Create vendor form'))));
  }

  /* Decided requirement groups for a vendor type. Groups marked not required ask for no insurance. */
  function groupsFor(vendorType) { return ((state.req && state.req.groups) || []).filter(g => g.vendorType === vendorType && C.live(g)); }
  /* What the picked requirements mean for the vendor's form. A tier in force with every coverage set to Not required
     asks for nothing and stays on the list, so this line under the list says so. It is never cut off the way a long
     entry in a closed list is. While the requirements for the vendor type are undecided it says nothing. */
  function asksNote(select, groups, id, decided) {
    const note = h('p', { class: 'small mute', id, style: 'margin:6px 0' });
    select.setAttribute('aria-describedby', id);
    const update = () => {
      const g = groups.find(x => x.id === select.value);
      note.textContent = !decided ? ''
        : !groups.length ? 'The vendor form will have no Insurance step.'
        : !g ? ''
        : C.asks(g) ? 'The vendor sees a sample certificate built from these.'
        : 'These requirements ask for no insurance. The vendor form will have no Insurance step.';
    };
    select.addEventListener('change', update);
    update();
    return note;
  }

  async function formConfig(id, vendorName, vendorType, formId, group) {
    const agreements = [];
    for (const a of state.agreements.agreements) {
      const data = await S.readAgreementFile(state.root, a);
      const item = { id: a.id, name: a.name, kind: a.kind, version: a.version, sha256: a.sha256 };
      if (a.kind === 'pdf') item.dataB64 = SEAL.b64(data); else item.text = Z.text(data);
      agreements.push(item);
    }
    const c = state.settings.company;
    return { schemaVersion: '1.0', kind: 'vendor-intake/form-config', formId, formVersion: FORM_VERSION, createdAt: nowIso(),
      vendorId: id, vendorName, vendorType, company: { name: c.name, contactEmail: c.contactEmail || '', contactPhone: c.contactPhone || '' }, agreements,
      insurance: C.sampleSpec(group, c, { vendorName }) };
  }
  function configJson(config) { return JSON.stringify(config).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029'); }
  function formHtml(json) { return FORM.html.replace(FORM.marker, () => json); }
  function newFormId(id) { const r = crypto.getRandomValues(new Uint8Array(4)); return id + '-' + Array.from(r, b => b.toString(16).padStart(2, '0')).join(''); }

  /* The form is built from the requirements group the reviewer named. A group is never picked for them:
     when the vendor type has groups in force, one of them has to be named. */
  async function writeForm(id, vendorName, vendorType, groupId) {
    const live = groupsFor(vendorType);
    const group = live.find(g => g.id === groupId) || null;
    if (live.length && !group) throw new Error('Pick the insurance requirements for this form.');
    const formId = newFormId(id);
    const passphrase = SEAL.newPassphrase();
    const json = configJson(await formConfig(id, vendorName, vendorType, formId, group));
    const html = formHtml(json);
    const configSha256 = await Z.sha256Hex(Z.bytes(json));
    const invites = await state.root.getDirectoryHandle('invites', { create: true });
    const file = await S.freeName(invites, V.safeName(id + ' ' + vendorName, 70) + ' vendor form.html');
    await S.writeBytes(invites, file, new TextEncoder().encode(html));
    return { formId, passphrase, html, file, requirementsGroup: group ? group.id : null, configSha256, asks: C.asks(group) ? group.label : null };
  }

  /* One form at a time, for a first invite and for a new form alike: a second press while the first is still being
     written does nothing, so a double click cannot leave two records for one file. */
  let makingForm = false;
  async function oneFormAtATime(make) {
    if (makingForm) return;
    makingForm = true;
    try { await make(); } finally { makingForm = false; }
  }

  function createInvite(type, vendorName, vendorEmail, groupId) {
    return oneFormAtATime(async () => {
      const names = state.list.vendors.map(v => v.dirName);
      for await (const [n] of (await state.root.getDirectoryHandle('invites', { create: true })).entries()) names.push(n);
      const id = V.nextId(names);
      const f = await writeForm(id, vendorName, type, groupId);
      await S.createVendor(state.root, { type: 'invited', at: nowIso(), vendorId: id, vendorName, vendorType: type, vendorEmail, by: by(),
        formId: f.formId, formFile: 'invites/' + f.file, passphrase: f.passphrase, requirementsVersion: state.req.version || 0, agreementsVersion: state.agreements.version,
        requirementsGroup: f.requirementsGroup, configSha256: f.configSha256 });
      inviteDone(id, vendorName, f);
    });
  }

  /* A new form keeps the requirements the vendor's form already has, while those are in force. When they are not
     (the tier was set aside, or none is on record), the reviewer names one of the tiers in force. A tier is never
     picked for the reviewer. When no tier of the vendor type is in force, the new form asks for no insurance. */
  async function reissue(v, fromVendor) {
    const live = groupsFor(v.summary.type);
    const wanted = v.summary.requirementsGroup;
    if (!live.length || live.some(g => g.id === wanted)) return makeNewForm(v, live.length ? wanted : null);
    reissueAsk(v, live, wanted, fromVendor);
  }
  function reissueAsk(v, live, wanted, fromVendor) {
    const old = wanted ? ((state.req && state.req.groups) || []).find(g => g.id === wanted) : null;
    const why = !wanted ? 'No insurance requirements are on record for this vendor\'s form.'
      : old ? 'This vendor\'s form was made for ' + old.label + ', which is no longer in force.'
      : 'The requirements this vendor\'s form was made from are no longer in force.';
    const pick = h('select', { id: 'reissue-group' }, live.length > 1 ? h('option', { value: '' }, 'Pick the tier for this vendor') : null,
      live.map(g => h('option', { value: g.id }, g.label)));
    const box = h('div');
    pick.addEventListener('change', () => box.replaceChildren());
    render(flash(), h('div', { class: 'card', id: 'reissue-ask', style: 'max-width:720px' },
      h('h1', {}, 'Make a new form for ' + v.id + ' ' + v.summary.name),
      h('div', { class: 'banner warn', id: 'reissue-why' }, why + (live.length > 1 ? ' Pick the requirements the new form should use.' : ' The new form will use the requirements below.')),
      box,
      h('div', { class: 'field' }, h('label', { for: 'reissue-group' }, 'Insurance requirements for the new form'), pick, asksNote(pick, live, 'reissue-asks', true), tierGuide(pick, live, 'reissue-tier')),
      /* Cancel goes back to where the reviewer was: the vendor they had open, or the list. */
      h('div', { class: 'row' }, fromVendor ? h('button', { class: 'btn', onclick: () => openVendor(v.id) }, 'Cancel') : backLink('Cancel'),
        h('button', { class: 'btn pri', id: 'reissue-make', onclick: async () => {
          if (!pick.value) return err(box, 'Pick the insurance requirements for the new form.');
          try { await makeNewForm(v, pick.value); }
          catch (e) { err(box, e.message); }
        } }, 'Make the new form'))));
  }
  function makeNewForm(v, groupId) {
    return oneFormAtATime(async () => {
      const f = await writeForm(v.id, v.summary.name, v.summary.type, groupId);
      await S.writeEvent(v.handle, { type: 'form-reissued', at: nowIso(), vendorId: v.id, by: by(), formId: f.formId, formFile: 'invites/' + f.file, passphrase: f.passphrase,
        agreementsVersion: state.agreements.version, requirementsGroup: f.requirementsGroup, configSha256: f.configSha256 });
      await S.rebuildSummary(v.handle);
      inviteDone(v.id, v.summary.name, f, true);
    });
  }

  function inviteDone(id, vendorName, f, again) {
    const c = state.settings.company;
    const message = 'Hello,\n\n' + c.name + ' uses a vendor setup form for new vendors. Please open the form below on any computer or phone, fill it in, and download the locked file at the end.\n\n' +
      '[Link to the form on your website or share link]\n\n' +
      'Call ' + (c.contactPhone || 'us') + ' when you reach the last step. We will give you the passphrase that locks the file. Then email the file to ' + (c.contactEmail || 'us') + '.\n\n' +
      'Please do not email your full tax ID or bank account number. The form asks only for what it needs.\n\nThank you,\n' + (me().name || c.name);
    const msg = h('textarea', { id: 'invite-message', rows: '11', readonly: true }); msg.value = message;
    render(h('div', { class: 'card', style: 'max-width:760px' },
      h('h1', {}, (again ? 'New vendor form for ' : 'Vendor form ready: ') + id + ' ' + vendorName),
      h('div', { class: 'banner ok', role: 'status' }, 'Saved in invites/' + f.file + '. The vendor is in 1 New.'),
      h('p', { id: 'form-asks' }, f.asks ? 'This form asks for insurance, using your requirements for ' + f.asks + '.' : 'This form asks for no insurance.'),
      h('h3', {}, 'Passphrase for this vendor'),
      h('p', { class: 'code', id: 'passphrase' }, f.passphrase),
      h('p', { class: 'small mute' }, 'Give it to the vendor by phone when they call, never by email. It is kept in this vendor\'s folder, so anyone with access to the records folder can see it.'),
      h('div', { class: 'row' },
        h('button', { class: 'btn pri', id: 'download-form', onclick: () => saveBlob(new TextEncoder().encode(f.html), f.file, 'text/html') }, 'Download vendor form'),
        h('button', { class: 'btn', onclick: () => navigator.clipboard && navigator.clipboard.writeText(message) }, 'Copy email message')),
      h('h3', { style: 'margin-top:14px' }, 'Email message'), msg,
      h('p', { class: 'small mute' }, 'Post the form file on your website, or upload it to OneDrive, Google Drive or Dropbox and share a download link. Email attachments of HTML files are often blocked.'),
      h('div', { class: 'row', style: 'margin-top:10px' }, backLink())));
  }

  /* ---------- import (mockup: Import a submission) ---------- */
  function importScreen() {
    const file = h('input', { type: 'file', id: 'imp-file', accept: '.visub' });
    const pass = h('input', { type: 'text', id: 'imp-pass', autocomplete: 'off', placeholder: 'ABCD-EFGH-JKLM' });
    const box = h('div', { id: 'imp-result' });
    let bytes = null, header = null, vendor = null;
    file.addEventListener('change', async () => {
      box.replaceChildren();
      const f = file.files && file.files[0]; if (!f) return;
      try {
        bytes = new Uint8Array(await f.arrayBuffer());
        header = SEAL.readHeader(bytes).header;
        vendor = await findVendor(header.vendorId);
        if (!vendor) return err(box, 'This file is for ' + header.vendorId + ', and there is no ' + header.vendorId + ' in this records folder.');
        const known = vendor.events.filter(e => (e.type === 'invited' || e.type === 'form-reissued') && e.formId === header.formId);
        if (known.length) pass.value = known[known.length - 1].passphrase;
        box.replaceChildren(h('div', { class: 'banner info' }, 'File for ' + vendor.id + ' ' + vendor.summary.name + '. ' +
          (known.length ? 'Passphrase filled in from this vendor\'s records.' : 'This form is not in the vendor\'s records. Type the passphrase you gave them.')));
      } catch (e) { err(box, e.message); }
    });
    const unlock = h('button', { class: 'btn pri', id: 'unlock', onclick: async () => {
      if (!bytes || !vendor) return err(box, 'Choose the vendor\'s file first.');
      unlock.disabled = true; unlock.textContent = 'Unlocking...';
      try { await preview(bytes, pass.value, vendor, box); }
      catch (e) { err(box, e.message); }
      finally { unlock.disabled = false; unlock.textContent = 'Unlock and check'; }
    } }, 'Unlock and check');
    render(flash(), h('div', { class: 'card', style: 'max-width:860px' },
      h('h1', {}, 'Import a submission'),
      needName(),
      h('div', { class: 'grid2' },
        h('div', { class: 'field' }, h('label', { for: 'imp-file' }, 'Vendor\'s file (.visub)'), file),
        h('div', { class: 'field' }, h('label', { for: 'imp-pass' }, 'Passphrase you gave the vendor by phone'), pass)),
      h('div', { class: 'row' }, backLink('Cancel'), unlock),
      box));
  }

  /* Unlock, check every file's code, compare with the last submission. Nothing is saved yet. */
  async function openSubmission(bytes, passphrase) {
    const { header, data } = await SEAL.open(bytes, passphrase);
    const entries = Z.unzip(data);
    const byName = new Map(entries.map(e => [e.name, e.data]));
    const man = byName.get('manifest.json');
    if (!man) throw new Error('The file has no manifest. It was not made by a Vendor Intake form.');
    const manifest = JSON.parse(Z.text(man));
    const checkCode = Z.checkCode(await Z.sha256Hex(man));
    let matched = 0; const bad = [];
    for (const f of manifest.files) {
      const d = byName.get(f.name);
      if (!d || (await Z.sha256Hex(d)) !== f.sha256) bad.push(f.name); else matched++;
    }
    const listed = new Set(manifest.files.map(f => f.name).concat('manifest.json'));
    for (const e of entries) if (!listed.has(e.name)) bad.push(e.name + ' (not in the manifest)');
    if (bad.length) throw new Error('These files do not match their check codes: ' + bad.join(', ') + '. Ask the vendor to send the file again.');
    const sub = JSON.parse(Z.text(byName.get('submission.json')));
    if (sub.kind !== 'vendor-intake/submission' || sub.vendorId !== header.vendorId || sub.formId !== header.formId) throw new Error('The submission inside does not match the file label.');
    return { header, sub, byName, manifest, checkCode, matched };
  }

  async function previousSubmission(vendor) {
    const imports = vendor.events.filter(e => e.type === 'submission-imported');
    if (!imports.length) return null;
    const last = imports[imports.length - 1];
    try { return await S.readJson(await vendor.handle.getDirectoryHandle('submissions'), last.jsonFile); } catch (e) { return null; }
  }

  /* Checks against this company's own records: the form it sent and its own agreement text. Never against the vendor's file. */
  async function ownChecks(vendor, sub) {
    const sent = vendor.events.filter(e => (e.type === 'invited' || e.type === 'form-reissued') && e.formId === sub.formId).pop();
    const hist = await S.agreementHistory(state.root);
    return V.formChecks({ sub, sentConfigSha: sent && sent.configSha256, ownAgreement: (id, ver) => hist.get(id + '@' + ver) || null });
  }

  async function preview(bytes, passphrase, vendor, box) {
    const o = await openSubmission(bytes, passphrase);
    o.checks = await ownChecks(vendor, o.sub);
    const sent = vendor.events.filter(e => (e.type === 'invited' || e.type === 'form-reissued') && e.formId === o.sub.formId).pop();
    const group = sent && sent.requirementsGroup ? ((state.req && state.req.groups) || []).find(g => g.id === sent.requirementsGroup) : null;
    const prev = await previousSubmission(vendor);
    const diff = V.diffSubmissions(prev, o.sub);
    const bank = V.bankChanged(prev, o.sub);
    const docs = o.sub.documents || [];
    const save = h('button', { class: 'btn pri', id: 'save-import' }, 'Save to vendor folder');
    save.addEventListener('click', async () => {
      save.disabled = true;
      try { await saveImport(vendor, bytes, o, prev, bank); }
      catch (e) { save.disabled = false; err(box, e.message); }
    });
    box.replaceChildren(...[
      h('div', { class: 'banner ok', role: 'status' }, 'Unlocked. All ' + o.matched + ' file check codes match. Check code ', h('b', { id: 'imp-code' }, o.checkCode), '.'),
      h('div', { class: 'card', id: 'own-checks' }, h('h3', {}, 'Checked against your own records, not the vendor\'s file'),
        h('ul', { class: 'checks' }, o.checks.map(c => h('li', { class: c.ok ? 'ok' : 'bad', 'data-check': c.id }, h('span', { 'aria-hidden': 'true' }, c.ok ? '\u2713 ' : '\u2717 '), c.text)),
          /* Said only while the tier this form was made from asks for insurance. */
          sent && C.asks(group) ? h('li', { class: 'ok', 'data-check': 'insurance' }, h('span', { 'aria-hidden': 'true' }, '\u2713 '),
            'Insurance is compared to your own requirements' + (group ? ' (' + group.label + ')' : '') + ', never to anything in their file.') : null)),
      o.checks.some(c => !c.ok) ? h('div', { class: 'banner bad', id: 'tamper-flag' }, h('b', {}, 'Something in this file doesn\'t match your records. '),
        'You can still save it. It shows on What\'s missing until you sort it out.') : null,
      prev ? h('div', { class: 'banner info' }, 'This is a re-submission. Changes since ' + short(prev.createdAt) + ' are marked.') : null,
      bank ? h('div', { class: 'banner bad', id: 'bank-flag' }, h('b', {}, 'Payment details changed. '),
        'Bank ' + ((prev.payment || {}).bankName || '') + ' ending ' + ((prev.payment || {}).last4 || '') + ' is now ' + (o.sub.payment.bankName || '') + ' ending ' + (o.sub.payment.last4 || '') +
        '. Call back on the number already on file, not one in this submission, before paying. A second person approves the change.') : null,
      h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'What came in'), h('th', {}, prev ? 'Since the last submission' : ''))),
        h('tbody', {}, diff.map(d => h('tr', { 'data-section': d.section }, h('td', {}, d.section),
          h('td', {}, d.change === 'changed' ? chip('Changed', 'warn') : d.change === 'same' ? chip('Same', 'ok') : chip('New', 'br')))),
          docs.map(d => h('tr', {}, h('td', {}, 'Document: ' + d.role.toUpperCase() + ' (' + d.originalName + ')'), h('td', {}, chip('Match', 'ok')))))),
      h('p', { class: 'small mute' }, 'Signed by ' + o.sub.signature.name + ', ' + o.sub.signature.title + ', ' + fmtDate(o.sub.signature.at) + (o.sub.signature.paper ? ' on paper (page attached).' : ' with a typed signature.')),
      h('div', { class: 'row' }, save)].filter(Boolean));
  }

  async function saveImport(vendor, bytes, o, prev, bank) {
    const at = nowIso(), day = at.slice(0, 10);
    const subs = await vendor.handle.getDirectoryHandle('submissions', { create: true });
    const docsDir = await vendor.handle.getDirectoryHandle('documents', { create: true });
    const sealed = await S.freeName(subs, day + ' submission.visub');
    await S.writeBytes(subs, sealed, bytes);
    const jsonFile = await S.freeName(subs, V.stamp(at) + ' submission.json');
    await S.writeJson(subs, jsonFile, o.sub);
    const saved = [];
    for (const d of o.sub.documents || []) {
      const ext = (/\.([a-z0-9]{2,5})$/i.exec(d.file) || [, 'bin'])[1].toLowerCase();
      const name = await S.freeName(docsDir, day + ' ' + V.safeName(d.role, 20) + '.' + ext);
      await S.writeBytes(docsDir, name, o.byName.get(d.file));
      saved.push(name);
    }
    const summ = await S.freeName(docsDir, day + ' summary.html');
    await S.writeBytes(docsDir, summ, o.byName.get('summary.html'));
    const keep = vendor.folder === '4 Complete';
    await S.writeEvent(vendor.handle, { type: 'submission-imported', at, vendorId: vendor.id, by: by(), file: 'submissions/' + sealed, jsonFile,
      checkCode: o.checkCode, filesMatched: o.matched, documents: saved, received: day, keepStatus: keep || undefined, formChecks: o.checks,
      summary: V.submissionSummary(o.sub), bankChanged: bank || undefined,
      bankFrom: bank ? { bankName: prev.payment.bankName, last4: prev.payment.last4 } : undefined,
      bankTo: bank ? { bankName: o.sub.payment.bankName, last4: o.sub.payment.last4 } : undefined });
    const fresh = await findVendor(vendor.id);
    await settle(fresh);
    await writeRegisterQuietly();
    state.msg = ['ok', 'Saved. ' + vendor.id + ' is ' + V.STATUS_LABEL[(await findVendor(vendor.id)).summary.status].toLowerCase() + '.'];
    openVendor(vendor.id);
  }

  /* ---------- vendor file ---------- */
  let openId = null;
  async function leaveVendor(go) {
    if (openId) { try { await S.clearLock(state.root, openId, person()); } catch (e) { /* lock may be gone */ } openId = null; }
    go();
  }

  async function openVendor(id, opts) {
    const seq = state.seq = (state.seq || 0) + 1;
    const v = await findVendor(id);
    if (seq !== state.seq) return;
    if (!v) { state.msg = ['bad', id + ' is not in this records folder any more.']; return show('home'); }
    const ls = V.lockState(v.lock, person());
    const readOnly = ls.held && !(opts && opts.takeOver);
    if (!readOnly) { await S.writeLock(state.root, id, person()); openId = id; }
    await S.rebuildSummary(v.handle);
    if (seq !== state.seq) { if (!readOnly) await S.clearLock(state.root, id, person()); openId = null; return; }
    const sub = await latestSubmission(v);
    if (seq !== state.seq) return;
    state.view = 'vendor';
    vendorScreen(v, readOnly, ls, sub);
  }

  /* The newest imported submission.json, or null. */
  async function latestSubmission(v) {
    const e = v.events.filter(x => x.type === 'submission-imported' && x.jsonFile).pop();
    if (!e) return null;
    try { return await S.readJson(await v.handle.getDirectoryHandle('submissions'), e.jsonFile); } catch (err) { return null; }
  }

  /* What's missing: each gap named, from fixed rules. The reviewer makes the call. */
  function gapsCard(v, sub) {
    const imp = v.events.filter(e => e.type === 'submission-imported').pop();
    const gaps = V.findGaps({ summary: v.summary, submission: sub, agreements: state.agreements.agreements, now: new Date(), checks: imp && imp.formChecks });
    const foot = h('p', { class: 'small mute', style: 'margin:8px 0 0' }, 'These are fixed rules, not advice; the final call is yours.');
    if (!gaps.length) return h('div', { class: 'card', id: 'gaps' }, h('h3', {}, "What's missing"), h('div', { class: 'banner ok', style: 'margin:0' }, 'Nothing missing by these rules.'), foot);
    return h('div', { class: 'card', id: 'gaps' }, h('h3', {}, "What's missing (" + gaps.length + ')'),
      h('ul', { class: 'gaps' }, gaps.map(g => h('li', { 'data-gap': g.id }, g.text))), foot);
  }

  function vendorScreen(v, readOnly, ls, sub) {
    const s = v.summary, l = s.latest || {};
    const reack = V.agreementsToReack(s.acknowledged, state.agreements.agreements);
    const actions = [];
    if (!readOnly && (s.status === 'submitted' || s.status === 'needs-info')) actions.push(h('button', { class: 'btn pri', id: 'start-review', onclick: async () => {
      await S.writeEvent(v.handle, { type: 'review-started', at: nowIso(), vendorId: v.id, by: by() });
      try { await settle(await findVendor(v.id)); state.msg = ['ok', 'Review started. ' + v.id + ' moved to 2 In Progress.']; }
      catch (e) { state.msg = ['bad', e.message]; }
      openVendor(v.id);
    } }, s.status === 'needs-info' ? 'Review again' : 'Start review'));
    if (!readOnly && s.status === 'invited') actions.push(h('button', { class: 'btn', onclick: () => reissue(v, true) }, 'Make a new form'));
    actions.push(h('button', { class: 'btn desk-only', id: 'save-file', onclick: () => saveVendorFile(v) }, 'Save Vendor File.html'));
    actions.push(h('button', { class: 'btn desk-only', onclick: () => window.print() }, 'Print'));

    const full = h('button', { class: 'btn phone-only', type: 'button', id: 'open-full', 'aria-expanded': 'false', onclick: () => {
      const open = document.body.classList.toggle('full-file');
      full.setAttribute('aria-expanded', open ? 'true' : 'false');
      full.textContent = open ? 'Hide the full file' : 'Open the full file';
    } }, 'Open the full file');
    document.body.classList.remove('full-file');
    render(flash(),
      h('div', { class: 'row', style: 'justify-content:space-between' }, backLink(), h('div', { class: 'row', id: 'vendor-actions' }, actions, full)),
      readOnly ? h('div', { class: 'banner warn', id: 'locked' }, ls.name + ' is reviewing this vendor (since ' + fmtDate(ls.at) + '). You can look; changes are off. ',
        person().role === 'approver' ? h('button', { class: 'btn', onclick: () => openVendor(v.id, { takeOver: true }) }, 'Take over') : 'An approver can take over.') : null,
      v.conflicts.length ? h('div', { class: 'banner warn' }, 'Sync conflict copies in this vendor\'s log: ' + v.conflicts.join('; ') + '. Nothing was deleted.') : null,
      h('div', { class: 'card' },
        h('div', { class: 'row', style: 'justify-content:space-between' }, h('h1', {}, v.id + ' ' + s.name), chip(V.STATUS_LABEL[s.status], V.STATUS_CHIP[s.status])),
        h('p', { class: 'small mute' }, V.TYPE_LABEL[s.type] + '. Folder: ' + v.folder + '/' + v.dirName + '.'),
        l.legalName ? h('dl', { class: 'sum' },
          [['Legal name', l.legalName], ['DBA', l.dba], ['Business type', V.ENTITY[l.entityType]], ['Main contact', [l.email, l.phone].filter(Boolean).join(', ')],
            ['Tax ID', l.tinType === 'foreign' ? 'Foreign (W-8BEN-E)' : (l.tinType || '').toUpperCase() + ' ending ' + l.tinLast4],
            ['Payment', l.paymentMethod + (l.bankLast4 ? ', ' + l.bankName + ' ending ' + l.bankLast4 : '')],
            ['Signed', l.signedBy + ', ' + fmtDate(l.signedAt)]].filter(r => r[1]).map(([k, val]) => [h('dt', {}, k), h('dd', {}, val)]))
          : h('p', { class: 'mute' }, 'No submission yet. Invited ' + short(s.invitedAt) + ' by ' + s.invitedBy.name + '.')),
      decisionCard(v, readOnly),
      gapsCard(v, sub),
      coiCard(v, readOnly),
      bankCard(v, readOnly),
      checklistCard(v, sub, readOnly),
      reack.length ? h('div', { class: 'banner warn', id: 'reack' }, h('b', {}, 'Agreement changed since this vendor agreed. '),
        reack.map(r => r.name + ' (agreed v' + r.agreed + ', now v' + r.current + ')').join('; '), '. Ask them to agree again at their next requalification.') : null,
      h('div', { class: 'card more' }, h('h3', {}, 'Every record, oldest first'),
        h('table', {}, h('tbody', {}, s.history.map(e => h('tr', {}, h('td', { class: 'small', style: 'white-space:nowrap' }, fmtDate(e.at)), h('td', {}, e.text), h('td', { class: 'small mute' }, e.by))))),
        h('p', { class: 'small mute' }, 'Nothing is deleted. Each record is its own dated file in log/.')),
      documentsCard(v),
      h('div', { class: 'card more' }, h('h3', {}, 'Incidents and job ratings'), h('p', { class: 'small mute' }, 'Reserved for build step 6. Incident Intake reports that name ' + v.id + ' and post-job ratings will show here.')));
  }

  function bankCard(v, readOnly) {
    const b = v.summary.bank;
    if (!b.flagged) return null;
    const box = h('div');
    const parts = [h('h3', {}, 'Bank change'),
      h('p', {}, 'From ' + (b.from ? b.from.bankName + ' ending ' + b.from.last4 : '?') + ' to ' + (b.to ? b.to.bankName + ' ending ' + b.to.last4 : '?') + ', flagged ' + fmtDate(b.flaggedAt) + '.'),
      b.callbacks.map(c => h('p', { class: 'small' }, 'Callback by ' + c.by.name + ' on ' + c.number + ' (number on file), ' + fmtDate(c.at) + ': ' + c.outcome)),
      b.approved ? h('div', { class: 'banner ok' }, 'Approved by ' + b.approved.by.name + ', ' + fmtDate(b.approved.at) + '.') : null, box];
    if (!readOnly && !b.approved) {
      const onFile = numbersOnFile(v);
      const pick = h('select', { id: 'cb-number' }, h('option', { value: '' }, 'Pick a number from your records'), onFile.map(n => h('option', { value: n.number }, n.number + ' (' + n.from + ')')));
      const other = h('input', { type: 'tel', id: 'cb-other', placeholder: 'Or type a number from your own records' });
      const fromFile = h('input', { type: 'checkbox', id: 'cb-onfile' });
      const outcome = h('input', { type: 'text', id: 'cb-outcome', placeholder: 'What the vendor confirmed, and who you spoke to' });
      parts.push(h('div', { class: 'grid2' },
        h('div', { class: 'field' }, h('label', { for: 'cb-number' }, 'Number you called'), pick),
        h('div', { class: 'field' }, h('label', { for: 'cb-other' }, 'Other number on file'), other)),
      h('label', { class: 'check' }, fromFile, h('span', {}, 'This number came from our records, not from the new submission or an email.')),
      h('div', { class: 'field' }, h('label', { for: 'cb-outcome' }, 'Result'), outcome),
      h('div', { class: 'row' },
        h('button', { class: 'btn', id: 'log-callback', onclick: async () => {
          const cb = { by: by(), number: pick.value || other.value, numberSource: fromFile.checked ? 'on-file' : 'unknown', outcome: outcome.value };
          const problems = V.checkCallback(cb);
          if (problems.length) return err(box, problems.join(' '));
          await S.writeEvent(v.handle, Object.assign({ type: 'bank-callback-logged', at: nowIso(), vendorId: v.id }, cb));
          state.msg = ['ok', 'Callback logged. A second person approves the change.'];
          openVendor(v.id);
        } }, 'Log callback'),
        h('button', { class: 'btn pri', id: 'approve-bank', onclick: async () => {
          const ok = V.canApproveBankChange(b, by());
          if (!ok.ok) return err(box, ok.reason);
          await S.writeEvent(v.handle, { type: 'bank-change-approved', at: nowIso(), vendorId: v.id, by: by() });
          state.msg = ['ok', 'Bank change approved.'];
          openVendor(v.id);
        } }, 'Approve bank change')));
    }
    return h('div', { class: 'card', id: 'bank-card' }, parts);
  }

  /* ---------- decision (build step 3): review checklist, decision, sign-off, additional approvers ---------- */
  const KIND_CHIP = { fail: ['Does not meet', 'bad'], below: ['Below target', 'warn'], check: ['Look at this', ''] };
  function reviewInputs(v, sub) {
    const s = v.summary;
    const imp = v.events.filter(e => e.type === 'submission-imported').pop();
    const gaps = V.findGaps({ summary: s, submission: sub, agreements: state.agreements.agreements, now: new Date(), checks: imp && imp.formChecks });
    const coi = v.events.filter(e => e.type === 'coi-checked').pop() || null;
    /* The same question the certificate card asks, so the two cannot disagree. */
    const insuranceAsked = C.coiNeeded(state.req.groups, s.type, s.requirementsGroup, coi && coi.groupId);
    return { coi, list: V.reviewChecklist({ summary: s, coi, insuranceAsked, gaps }) };
  }
  function itemList(items) {
    return h('ul', { class: 'review-list' }, items.map(i => h('li', { 'data-item': i.id, 'data-kind': i.kind }, chip(KIND_CHIP[i.kind][0], KIND_CHIP[i.kind][1]), ' ', i.text)));
  }
  const DONE_PHRASE = { 'needs-info': 'waits on more info from the vendor', 'not-approved': 'is not approved', approved: 'is approved', 'approved-exception': 'is approved with exception', 'in-review': 'is in review' };
  function doneText(id, status) {
    const f = V.folderFor(status);
    return id + ' ' + (DONE_PHRASE[status] || 'is ' + V.STATUS_LABEL[status].toLowerCase()) + (f === '2 In Progress' ? '.' : ' and moved to ' + f + '.');
  }
  const SUGGESTS = 'It suggests. You decide. These checks are recommendations from fixed rules, not legal, tax or insurance advice.';

  function checklistCard(v, sub, readOnly) {
    const s = v.summary;
    if (s.status !== 'in-review' || (s.decision && s.decision.waiting)) return null;
    const { list } = reviewInputs(v, sub);
    return h('div', { class: 'card', id: 'review-checklist' },
      h('h3', {}, 'Review checklist'),
      list.items.length ? itemList(list.items) : h('div', { class: 'banner ok', style: 'margin:0' }, 'Nothing on the list. What was checked meets the requirements.'),
      list.blockers.length ? h('div', { class: 'banner warn' }, list.blockers.join(' ')) : null,
      readOnly ? null : h('div', { class: 'row', style: 'margin-top:10px' },
        h('button', { class: 'btn', id: 'ask-info', onclick: () => decisionScreen(v, sub, 'needs-info') }, 'Ask for more info'),
        h('button', { class: 'btn pri', id: 'go-decision', onclick: () => decisionScreen(v, sub) }, 'Go to decision')),
      h('p', { class: 'small mute', style: 'margin:8px 0 0' }, SUGGESTS));
  }

  /* The decision on file, who has signed and who it waits on. An additional approver signs here. */
  function decisionCard(v, readOnly) {
    const s = v.summary, d = s.decision;
    if (!d) return null;
    const e = v.events.filter(x => x.type === 'decision-made').pop() || {};
    const parts = [h('div', { class: 'row', style: 'justify-content:space-between' }, h('h3', {}, 'Decision'),
      chip(d.withdrawn ? 'Withdrawn' : d.declined ? 'Not approved' : V.DECISION_LABEL[d.decision], d.withdrawn ? 'warn' : d.declined || d.decision === 'not-approved' ? 'bad' : d.decision === 'needs-info' || d.waiting ? 'warn' : 'ok'))];
    parts.push(h('p', { class: 'small' }, V.describe(e) + ' Recorded ' + fmtDate(d.at) + ' by ' + d.by.name + '.'));
    if (d.decision === 'needs-info' && s.status === 'needs-info')
      parts.push(h('p', { class: 'small mute' }, 'Send the vendor what you need. When their new copy comes in, import it as usual, or press Review again to go on without it.'));
    if (d.withdrawn)
      parts.push(h('div', { class: 'banner warn', id: 'withdrawn' }, 'Before every approver signed, ' + d.withdrawn.why + ' (' + fmtDate(d.withdrawn.at) + '). This decision no longer counts. Review the vendor and decide again.'));
    if (d.route.length) {
      parts.push(h('ol', { class: 'route', id: 'route' }, d.route.map((r, i) => {
        const sg = d.signed[i];
        const who = r.title + (r.name ? ' (' + r.name + ')' : '') + (i === d.route.length - 1 ? ', final say' : '');
        return h('li', { 'data-step': String(i) }, who + ': ',
          sg ? (sg.approve ? 'approved by ' : 'not approved by ') + sg.by.name + ', ' + fmtDate(sg.at) + (sg.note ? '. ' + sg.note : '')
            : d.waiting && i === d.signed.length ? h('b', {}, 'waiting') : d.declined || d.withdrawn ? 'not needed' : 'next');
      })));
    }
    if (s.status === 'approved-exception' && d.endsOn)
      parts.push(h('p', { class: 'small mute' }, 'The exception ends ' + d.endsOn + '. The date is on record only; the app doesn\'t remind anyone yet.'));
    if (d.waiting) {
      parts.push(h('p', { class: 'small mute' }, 'Waiting on ' + d.waiting.title + '. They open this vendor in the shared records folder and sign here. The app can\'t email them.'));
      if (!readOnly) {
        const box = h('div');
        const note = h('textarea', { id: 'sign-note', rows: '2', placeholder: 'Note (needed if you don\'t approve)' });
        const sign = async approve => {
          const ok = V.canSignStep(s, person());
          if (!ok.ok) return err(box, ok.reason);
          if (!approve && !note.value.trim()) return err(box, 'Say why it is not approved.');
          await S.writeEvent(v.handle, { type: 'approval-signed', at: nowIso(), vendorId: v.id, by: by(), step: d.signed.length, title: d.waiting.title,
            approve, note: note.value.trim() || undefined });
          try {
            await settle(await findVendor(v.id));
            const st = (await findVendor(v.id)).summary;
            state.msg = ['ok', st.decision.waiting ? 'Signed. It goes to ' + st.decision.waiting.title + ' next.'
              : 'Signed. ' + doneText(v.id, st.status)];
          } catch (x) { state.msg = ['bad', x.message]; }
          await writeRegisterQuietly();
          openVendor(v.id);
        };
        parts.push(h('div', { class: 'field' }, h('label', { for: 'sign-note' }, 'Your note'), note),
          h('div', { class: 'row' },
            h('button', { class: 'btn pri', id: 'sign-approve', onclick: () => sign(true) }, 'Approve as ' + d.waiting.title),
            h('button', { class: 'btn', id: 'sign-decline', onclick: () => sign(false) }, 'Don\'t approve')), box);
      }
    }
    if (!d.withdrawn) parts.push(h('div', { class: 'row', style: 'margin-top:10px' },
      h('button', { class: 'btn', id: 'print-record', onclick: () => printRecord(v) }, 'Print or save as PDF'),
      h('span', { class: 'small mute' }, 'One page to send your broker, carrier or adjuster.')));
    return h('div', { class: 'card', id: 'decision-card' }, parts);
  }

  /* ---------- One-page decision record ----------
     Who the vendor is, what was decided and why, what the certificate showed and who signed. The browser's print
     dialog prints it or saves it as a PDF. It is built from the saved records only, so it shows what is on file. */
  function decisionRecord(v) {
    const s = v.summary, d = s.decision, l = s.latest || {};
    const e = v.events.filter(x => x.type === 'decision-made').pop() || {};
    const coi = v.events.filter(x => x.type === 'coi-checked').pop();
    const ex = e.exception || {};
    const who = p => p ? [p.name, p.title].filter(Boolean).join(', ') : '';
    const label = d.withdrawn ? 'Withdrawn' : d.declined ? 'Not approved' : V.DECISION_LABEL[d.decision] + (d.waiting ? ', waiting on ' + d.waiting.title : '');
    const row = (k, val) => val ? h('tr', {}, h('th', { scope: 'row' }, k), h('td', {}, val)) : null;
    const facts = (...rows) => { const r = rows.filter(Boolean); return r.length ? h('table', { class: 'rec-facts' }, h('tbody', {}, r)) : null; };
    const sec = (title, ...kids) => { const k = kids.flat().filter(Boolean); return k.length ? h('section', {}, h('h2', {}, title), k) : null; };
    const coiRows = coi ? [...coi.result.lines, ...coi.result.conditions].filter(x => x.result !== 'n-a').map(x =>
      h('tr', {}, h('td', {}, x.label), h('td', {}, R.RESULT_LABEL[x.result] || x.result), h('td', {}, (x.reasons ? x.reasons.join(' ') : x.reason) || 'Meets every limit.'))) : [];
    return h('article', { id: 'decision-record', class: 'record', 'aria-hidden': 'true' },
      h('header', {}, h('div', {}, h('b', {}, (state.settings.company && state.settings.company.name) || 'Vendor Intake'), h('div', {}, 'Vendor decision record')),
        h('div', { class: 'rec-printed' }, 'Printed ' + fmtDate(new Date().toISOString()))),
      sec('Vendor', facts(row('Vendor', v.id + ' ' + (l.legalName || s.name)), row('Doing business as', l.dba), row('Vendor type', V.TYPE_LABEL[s.type] || s.type),
        row('Held to', coi ? (coi.groupLabel || coi.groupId) + ', requirements version ' + coi.requirementsVersion : null))),
      sec('Decision', h('p', { class: 'rec-decision' }, label),
        facts(row('Decided by', who(d.by)), row('Date', fmtDate(d.at)), row('Signed by', who(e.signoff)), row('Reason', e.reason), row('Asked the vendor for', e.needs),
          row('Why approved anyway', ex.reason), row('Conditions', ex.conditions), row('Exception ends', ex.endsOn || d.endsOn),
          row('Withdrawn', d.withdrawn ? d.withdrawn.why + ' (' + fmtDate(d.withdrawn.at) + ')' : null))),
      (ex.items || []).length ? sec('What did not meet the requirements', h('ul', {}, ex.items.map(i => h('li', {}, i.text)))) : null,
      (e.business || []).length ? sec('Business decision: taking less than the target', h('ul', {}, e.business.map(b => h('li', {}, b.text + (b.reason ? '. Why: ' + b.reason : ''))))) : null,
      coi ? sec('Certificate of insurance', h('p', {}, 'Named insured: ' + coi.coi.insuredName + '. Checked ' + fmtDate(coi.at) + ' by ' + who(coi.by) + '.' +
          (coi.nameMatch && !coi.nameMatch.ok ? ' ' + coi.nameMatch.text : '')),
        coiRows.length ? h('table', { class: 'rec-coi' }, h('thead', {}, h('tr', {}, h('th', {}, 'Requirement'), h('th', {}, 'Result'), h('th', {}, 'Why'))), h('tbody', {}, coiRows)) : null) : null,
      (e.checked || []).length ? sec('Checked by the reviewer', h('ul', { class: 'rec-checked' }, e.checked.map(c => h('li', {}, c.text)))) : null,
      d.route.length ? sec('Approvals', h('ol', {}, d.route.map((r, i) => {
        const sg = d.signed[i];
        return h('li', {}, r.title + (r.name ? ' (' + r.name + ')' : '') + ': ' + (sg ? (sg.approve ? 'approved by ' : 'not approved by ') + sg.by.name + ', ' + fmtDate(sg.at) + (sg.note ? '. ' + sg.note : '')
          : d.waiting && i === d.signed.length ? 'waiting' : 'not needed'));
      }))) : null,
      h('footer', {}, 'From the records in Vendor Intake. ' + SUGGESTS));
  }

  function printRecord(v) {
    const old = document.getElementById('decision-record');
    if (old) old.remove();
    document.body.appendChild(decisionRecord(v));
    document.body.classList.add('printing-record');
    window.addEventListener('afterprint', () => { document.body.classList.remove('printing-record'); const r = document.getElementById('decision-record'); if (r) r.remove(); }, { once: true });
    window.print();
  }

  function decisionScreen(v, sub, preset) {
    const s = v.summary, { coi, list } = reviewInputs(v, sub);
    const msg = h('div');
    const KEYS = ['approve', 'approve-exception', 'not-approved', 'needs-info'];
    const radios = {};
    const radioRow = h('div', { class: 'row', role: 'radiogroup', 'aria-label': 'Decision', id: 'dec-pick' }, KEYS.map(k => {
      radios[k] = h('input', { type: 'radio', name: 'dec', id: 'dec-' + k, value: k, checked: k === preset, onchange: () => update() });
      return h('label', { class: 'check', for: 'dec-' + k }, radios[k], V.DECISION_LABEL[k]);
    }));
    const picked = () => (KEYS.find(k => radios[k].checked) || '');

    const checks = list.checks.map((c, i) => ({ item: c, box: h('input', { type: 'checkbox', id: 'chk-' + i, 'data-item': c.id }) }));
    const checkSec = h('div', { id: 'dec-checks' }, h('h3', {}, 'Checked by you'),
      h('p', { class: 'small mute' }, 'Tick each one once you have looked at it.'),
      checks.map(c => h('label', { class: 'check', for: c.box.id }, c.box, c.item.text)));

    const exReason = h('textarea', { id: 'ex-reason', rows: '3', placeholder: 'Why this vendor is approved anyway' });
    const exCond = h('textarea', { id: 'ex-conditions', rows: '2', placeholder: 'Conditions, like a new COI by a date, or limits on the work' });
    const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
    const exEnds = h('input', { type: 'date', id: 'ex-ends', min: tomorrow });
    const exSec = h('div', { id: 'dec-exception' }, h('h3', {}, 'Exception'),
      itemList(list.fails),
      h('div', { class: 'field' }, h('label', { for: 'ex-reason' }, 'Reason'), exReason),
      h('div', { class: 'field' }, h('label', { for: 'ex-conditions' }, 'Conditions (optional)'), exCond),
      h('div', { class: 'field' }, h('label', { for: 'ex-ends' }, 'Exception ends'), exEnds),
      h('p', { class: 'small mute' }, 'The end date is recorded. The app doesn\'t remind anyone yet.'));

    const biz = list.below.map((b, i) => ({ item: b, box: h('textarea', { id: 'biz-' + i, rows: '2', 'data-item': b.id, placeholder: 'Why taking less is fine for this vendor' }) }));
    const bizSec = h('div', { id: 'dec-business' }, h('h3', {}, 'Business decision'),
      h('p', { class: 'small mute' }, 'Taking less is a business decision, not a compliance failure.'),
      biz.map(b => h('div', { class: 'field' }, h('label', { for: b.box.id }, b.item.text), b.box)));

    const needs = h('textarea', { id: 'needs-text', rows: '3', placeholder: 'What the vendor needs to send, like a COI showing $2M general aggregate' });
    const needsSec = h('div', { id: 'dec-needs' }, h('div', { class: 'field' }, h('label', { for: 'needs-text' }, 'What you need from the vendor'), needs));
    const noReason = h('textarea', { id: 'no-reason', rows: '3' });
    const noSec = h('div', { id: 'dec-no' }, h('div', { class: 'field' }, h('label', { for: 'no-reason' }, 'Reason'), noReason));

    const me = person();
    const confirm = h('input', { type: 'checkbox', id: 'sign-confirm' });
    const confirmText = h('span');
    const routeBox = h('div', { id: 'dec-route' });
    const signSec = h('div', { id: 'dec-sign' }, h('h3', {}, 'Sign-off'),
      h('p', { class: 'small' }, (me.name || 'No name yet') + ', ' + (me.title || 'no title yet') + ' (' + (me.role === 'approver' ? 'approver' : 'reviewer') + ')'),
      h('label', { class: 'check', for: 'sign-confirm' }, confirm, confirmText), routeBox);
    const foot = h('p', { class: 'small mute', id: 'dec-foot' });

    function update() {
      const d = picked(), route = V.routeFor(state.settings, list, d);
      const approving = d === 'approve' || d === 'approve-exception';
      checkSec.hidden = !approving || !checks.length;
      exSec.hidden = d !== 'approve-exception';
      bizSec.hidden = !approving || !biz.length;
      needsSec.hidden = d !== 'needs-info';
      noSec.hidden = d !== 'not-approved';
      signSec.hidden = !V.needsSignoff(list, d);
      confirmText.textContent = route.length
        ? 'I recommend this decision and send it to the approvers below. Recorded with today\'s date and time.'
        : 'I approve ' + (d === 'approve-exception' ? 'the exception' : '') + (d === 'approve-exception' && biz.length ? ' and ' : '') + (biz.length ? 'the business decision' : '') + ' above. Recorded with today\'s date and time.';
      routeBox.replaceChildren(...(route.length ? [h('p', { class: 'small' }, 'Then it goes to:'),
        h('ol', { class: 'route' }, route.map((r, i) => h('li', {}, r.title + (r.name ? ' (' + r.name + ')' : '') + (i === route.length - 1 ? ', final say' : ''))))]
        : me.role === 'approver' ? [] : [h('p', { class: 'small warnnote' }, 'An approver signs this. Switch to Approver in Settings, or add additional approvers there.')]));
      foot.textContent = 'Saved as a new dated file. Nothing is overwritten. ' + (!d ? '' : route.length ? 'The vendor stays in 2 In Progress until the last approver signs.'
        : d === 'needs-info' ? 'The vendor stays in 2 In Progress.' : d === 'not-approved' ? 'The vendor moves to 3 Failed.' : 'The vendor moves to 4 Complete.');
    }

    const save = h('button', { class: 'btn pri', id: 'save-decision', onclick: async () => {
      const dec = picked();
      const route = V.routeFor(state.settings, list, dec);
      const d = { decision: dec, reason: noReason.value, needs: needs.value,
        checked: Object.fromEntries(checks.map(c => [c.item.id, c.box.checked])),
        exception: { reason: exReason.value, conditions: exCond.value, endsOn: exEnds.value },
        business: Object.fromEntries(biz.map(b => [b.item.id, b.box.value])),
        signoff: Object.assign({}, me, { confirmed: confirm.checked }) };
      const problems = V.checkDecision(list, d, { today: today(), route });
      if (problems.length) return msg.replaceChildren(h('div', { class: 'banner bad', role: 'alert' }, problems.length === 1 ? problems[0] : h('ul', {}, problems.map(x => h('li', {}, x)))));
      save.disabled = true;
      const at = nowIso();
      const ev = { type: 'decision-made', at, vendorId: v.id, by: by(), decision: dec };
      if (dec === 'needs-info') ev.needs = needs.value.trim();
      if (dec === 'not-approved') ev.reason = noReason.value.trim();
      if (dec === 'approve' || dec === 'approve-exception') {
        ev.checked = list.checks.map(c => ({ id: c.id, text: c.text }));
        if (dec === 'approve-exception') ev.exception = Object.assign({ items: list.fails.map(f => ({ id: f.id, text: f.text })), reason: exReason.value.trim(), endsOn: exEnds.value },
          exCond.value.trim() ? { conditions: exCond.value.trim() } : {});
        if (biz.length) ev.business = biz.map(b => ({ id: b.item.id, text: b.item.text, reason: b.box.value.trim() }));
        if (V.needsSignoff(list, dec)) ev.signoff = { name: me.name, title: me.title, role: me.role, at };
        if (route.length) ev.route = route.map(r => r.name ? r : { title: r.title });
        if (coi) Object.assign(ev, { coiCheckedAt: coi.at, groupId: coi.groupId, requirementsVersion: coi.requirementsVersion });
      }
      await S.writeEvent(v.handle, ev);
      try {
        await settle(await findVendor(v.id));
        const st = (await findVendor(v.id)).summary;
        state.msg = ['ok', 'Decision saved. ' + (st.decision.waiting ? 'It goes to ' + st.decision.waiting.title + ' next.'
          : doneText(v.id, st.status))];
      } catch (x) { state.msg = ['bad', x.message]; }
      await writeRegisterQuietly();
      openVendor(v.id);
    } }, 'Save decision');

    render(flash(),
      h('div', { class: 'row', style: 'justify-content:space-between' }, h('button', { class: 'btn', id: 'back-to-vendor', onclick: () => openVendor(v.id) }, 'Back to ' + v.id)),
      h('div', { class: 'card', id: 'decision' },
        h('h1', {}, 'Decision for ' + v.id + ' ' + s.name),
        needName(),
        list.blockers.length ? h('div', { class: 'banner warn', id: 'dec-blockers' }, list.blockers.join(' ')) : null,
        list.items.length ? h('details', { open: true }, h('summary', {}, 'Review checklist (' + list.items.length + ')'), itemList(list.items))
          : h('p', { class: 'small mute' }, 'Nothing on the review checklist.'),
        radioRow, checkSec, exSec, bizSec, needsSec, noSec, signSec, msg,
        h('div', { class: 'row', style: 'justify-content:space-between;margin-top:12px' }, foot, save),
        h('p', { class: 'small mute' }, SUGGESTS)));
    update();
  }

  /* ---------- COI check: limits and conditions against the vendor type's requirements, and the named insured against the W-9 ---------- */
  const RESULT_CHIP = { pass: 'ok', 'below-target': 'warn', fail: 'bad', 'needs-info': 'warn', 'n-a': '' };
  const AM_RATINGS = ['A++', 'A+', 'A', 'A-', 'B++', 'B+', 'B', 'B-'];
  const AM_SIZES = ['XV', 'XIV', 'XIII', 'XII', 'XI', 'X', 'IX', 'VIII', 'VII', 'VI', 'V', 'IV', 'III', 'II', 'I'];
  function resultChip(r) { return chip(R.RESULT_LABEL[r] || r, RESULT_CHIP[r]); }
  function today() { return new Date().toISOString().slice(0, 10); }

  function coiResults(result, nm) {
    const rows = [];
    for (const l of result.lines) {
      if (l.result === 'n-a') continue;
      rows.push(h('tr', {}, h('td', {}, l.label), h('td', {}, resultChip(l.result)), h('td', { class: 'small' }, l.reasons.join(' ') || 'Meets every limit.')));
    }
    for (const c of result.conditions) {
      if (c.result === 'n-a') continue;
      rows.push(h('tr', {}, h('td', {}, c.label), h('td', {}, resultChip(c.result)), h('td', { class: 'small' }, c.reason)));
    }
    return [
      nm ? h('div', { class: 'banner ' + (nm.ok ? 'ok' : nm.result === 'dba' || nm.result === 'suffix-missing' ? 'warn' : nm.result === 'missing' || nm.result === 'no-w9' ? 'info' : 'bad'), id: 'coi-name' }, nm.text) : null,
      h('table', { id: 'coi-table' }, h('thead', {}, h('tr', {}, h('th', {}, 'Requirement'), h('th', {}, 'Result'), h('th', {}, 'Why'))), h('tbody', {}, rows))];
  }

  function coiCard(v, readOnly) {
    const s = v.summary, l = s.latest || {};
    /* Offered against the tiers that ask for some coverage. */
    const groups = C.coiGroups(state.req.groups, s.type);
    if (!groups.length) return null;
    const last = v.events.filter(e => e.type === 'coi-checked').pop();
    /* A vendor invited under a tier that asks for nothing needs no check. The card stays, so the reviewer can still
       check them against another tier when their work has changed; that check then counts. */
    const needed = C.coiNeeded(state.req.groups, s.type, s.requirementsGroup, last && last.groupId);
    const body = h('div');
    const head = h('div', { class: 'row', style: 'justify-content:space-between' }, h('h3', {}, 'Insurance (COI)'),
      last ? resultChip(last.result.overall) : chip(needed ? 'Not checked' : 'Not needed'));
    const parts = [head];
    if (last) parts.push(h('p', { class: 'small mute' }, 'Checked ' + fmtDate(last.at) + ' by ' + last.by.name + ' against ' + (last.groupLabel || last.groupId) +
      ', requirements version ' + last.requirementsVersion + '. Named insured: ' + last.coi.insuredName + '.'), coiResults(last.result, last.nameMatch));
    if (!needed) parts.push(h('p', { class: 'small mute', id: 'coi-why' }, last
      ? 'This check is not counted at review: this vendor\'s tier asks for no insurance.'
      : 'This vendor\'s tier asks for no insurance, so no certificate check is needed. Check one only if their work now fits a tier that asks for insurance.'));
    else if (!last) parts.push(h('p', { class: 'small mute' }, 'Enter what the certificate shows. Each line is checked against the requirements for this vendor type, and the named insured against the W-9.'));
    if (!readOnly) parts.push(h('button', { class: 'btn' + (last || !needed ? '' : ' pri'), id: 'coi-open', onclick: () => coiForm(v, groups, last, body, needed) }, last ? 'Check a new COI' : 'Check a COI'));
    parts.push(body);
    return h('div', { class: 'card', id: 'coi-card' }, parts);
  }

  function coiForm(v, groups, last, box, needed) {
    const s = v.summary, l = s.latest || {};
    const prev = last ? last.coi : null;
    const insured = h('input', { type: 'text', id: 'coi-insured', value: prev ? prev.insuredName : '', placeholder: 'Exactly as printed under INSURED' });
    const checkedOn = h('input', { type: 'date', id: 'coi-date', value: today() });
    /* Start on the tier last checked, else the tier this vendor was invited under. Never guess a tier. */
    const invited = groups.find(g => g.id === s.requirementsGroup);
    const startId = last && groups.some(g => g.id === last.groupId) ? last.groupId : invited ? invited.id : '';
    /* A lone tier is picked already only when this vendor is held to it. One who needs no check has to pick it. */
    const pick = h('select', { id: 'coi-group' }, groups.length > 1 || !needed ? h('option', { value: '' }, 'Pick the tier for this vendor') : null,
      groups.map(g => h('option', { value: g.id, selected: g.id === startId || null }, g.label)));
    const fromInvite = h('p', { class: 'small mute', id: 'coi-group-from' });
    const sampleNote = h('div');
    const lineBox = h('div'), live = h('div', { id: 'coi-live' }), msg = h('div');
    let inputs = null;

    function buildLines() {
      msg.replaceChildren();   // a message about the last pick does not outlive it
      const g = groups.find(x => x.id === pick.value);
      fromInvite.textContent = g && invited && g.id === invited.id ? 'This is the tier on the vendor\'s invite. Change it if their work has changed.' : '';
      sampleNote.replaceChildren(g && g.status === 'sample' ? h('p', { class: 'small warnnote' }, 'These are the shipped sample requirements. Nobody has accepted or edited them yet, so check them under Insurance requirements.') : '');
      if (!g) { inputs = null; lineBox.replaceChildren(h('p', { class: 'mute' }, 'Pick the tier first. Each tier has different limits.')); live.replaceChildren(); return; }
      const old = prev && last.groupId === g.id ? prev : null;
      inputs = { policies: {}, conditions: {} };
      const blocks = [];
      for (const line of g.lines) {
        if (line.requirement === 'not-required' && line.id !== 'umbrella') continue;
        const o = (old && old.policies[line.id]) || {};
        const p = inputs.policies[line.id] = { limits: {} };
        const kids = [];
        if (line.requirement === 'if-applicable' || line.id === 'umbrella') {
          p.applies = h('select', { id: 'coi-applies-' + line.id },
            h('option', { value: '' }, line.id === 'umbrella' ? 'Is there an umbrella?' : 'Does this apply to this vendor?'),
            h('option', { value: 'yes', selected: o.applies === true || null }, line.id === 'umbrella' ? 'Yes, on the COI' : 'Yes, it applies'),
            h('option', { value: 'no', selected: o.applies === false || null }, line.id === 'umbrella' ? 'No umbrella' : 'No, it doesn\'t apply'));
          kids.push(h('div', { class: 'field' }, h('label', { for: 'coi-applies-' + line.id }, line.id === 'umbrella' ? 'Umbrella' : 'Applies?'), p.applies));
        }
        const details = h('div', { class: 'coi-details' });
        p.carrier = h('input', { type: 'text', id: 'coi-carrier-' + line.id, value: o.carrier || '' });
        p.rating = h('select', { id: 'coi-rating-' + line.id }, h('option', { value: '' }, 'Rating'), AM_RATINGS.map(r => h('option', { value: r, selected: (o.amBest && o.amBest.rating === r) || null }, r)));
        p.size = h('select', { id: 'coi-size-' + line.id }, h('option', { value: '' }, 'Size'), AM_SIZES.map(r => h('option', { value: r, selected: (o.amBest && o.amBest.size === r) || null }, r)));
        p.expires = h('input', { type: 'date', id: 'coi-exp-' + line.id, value: o.expires || '' });
        details.append(h('div', { class: 'grid2' },
          h('div', { class: 'field' }, h('label', { for: 'coi-carrier-' + line.id }, 'Carrier'), p.carrier),
          h('div', { class: 'field' }, h('label', { for: 'coi-rating-' + line.id }, 'AM Best rating and size'), h('div', { class: 'row' }, p.rating, p.size)),
          h('div', { class: 'field' }, h('label', { for: 'coi-exp-' + line.id }, 'Policy expires'), p.expires)));
        const lims = [];
        for (const lim of line.limits) {
          const id = 'coi-lim-' + line.id + '-' + lim.key;
          const val = o.limits && o.limits[lim.key] != null ? R.money(o.limits[lim.key]) : '';
          const inp = p.limits[lim.key] = h('input', { type: 'text', class: 'money', id, inputmode: 'decimal', value: val });
          inp.addEventListener('change', () => { const n = R.parseMoney(inp.value); inp.classList.toggle('bad', Number.isNaN(n)); if (n != null && !Number.isNaN(n)) inp.value = R.money(n); });
          lims.push(h('div', { class: 'field' }, h('label', { for: id }, lim.label + (lim.target != null ? ' (required ' + R.money(lim.target) + ')' : '')), inp));
        }
        details.append(h('div', { class: 'grid2' }, lims));
        kids.push(details);
        const fs = h('fieldset', { class: 'coi-line' + (o.applies === false ? ' off' : '') }, h('legend', {}, line.label + (line.requirement === 'always' ? '' : line.requirement === 'if-applicable' ? ' (if it applies)' : ' (optional)')), kids);
        if (p.applies) p.applies.addEventListener('change', () => fs.classList.toggle('off', p.applies.value === 'no'));
        blocks.push(fs);
      }
      const conds = [];
      for (const c of g.conditions || []) {
        if (c.amBest || !c.required) continue;
        const was = old && old.conditions ? old.conditions[c.id] : undefined;
        const id = 'coi-cond-' + c.id;
        if (c.noticeDays != null) inputs.conditions[c.id] = h('input', { type: 'number', min: 0, id, value: was == null ? '' : String(was), placeholder: 'days' });
        else inputs.conditions[c.id] = h('select', { id }, h('option', { value: '' }, 'Pick one'),
          h('option', { value: 'yes', selected: was === true || null }, 'Yes, shown'), h('option', { value: 'no', selected: was === false || null }, 'No, not shown'));
        conds.push(h('div', { class: 'field' }, h('label', { for: id }, c.label + (c.noticeDays != null ? ' (days, required ' + c.noticeDays + ')' : '')), inputs.conditions[c.id]));
      }
      lineBox.replaceChildren(...blocks, h('h3', {}, 'Endorsements and conditions'), h('div', { class: 'grid2' }, conds));
      update();
    }

    function read() {
      const g = groups.find(x => x.id === pick.value);
      const coi = { insuredName: insured.value.trim(), checkedOn: checkedOn.value || today(), policies: {}, conditions: {} };
      for (const [id, p] of Object.entries(inputs.policies)) {
        const out = { limits: {} };
        if (p.applies) { if (p.applies.value === 'yes') out.applies = true; if (p.applies.value === 'no') out.applies = false; }
        if (p.carrier.value.trim()) out.carrier = p.carrier.value.trim();
        if (p.rating.value || p.size.value) out.amBest = { rating: p.rating.value, size: p.size.value };
        if (p.expires.value) out.expires = p.expires.value;
        for (const [k, inp] of Object.entries(p.limits)) { const n = R.parseMoney(inp.value); if (n != null && !Number.isNaN(n)) out.limits[k] = n; }
        if (id === 'umbrella' && out.applies === false) { out.limits = {}; delete out.expires; }
        coi.policies[id] = out;
      }
      for (const [id, inp] of Object.entries(inputs.conditions)) {
        if (inp.type === 'number') { if (inp.value !== '') coi.conditions[id] = Number(inp.value); }
        else if (inp.value) coi.conditions[id] = inp.value === 'yes';
      }
      return { g, coi };
    }

    function update() {
      if (!inputs || !pick.value) return null;   // the list tells us of a change before the lines for the new pick are drawn
      const { g, coi } = read();
      const result = R.evaluateCoi(g, coi);
      const nm = V.nameMatch(coi.insuredName, l.legalName, l.dba);
      live.replaceChildren(h('div', { class: 'row', style: 'justify-content:space-between' }, h('h3', {}, 'Result so far'), resultChip(result.overall)), ...coiResults(result, nm).filter(Boolean));
      return { g, coi, result, nm };
    }

    const save = h('button', { class: 'btn pri', id: 'coi-save', onclick: async () => {
      const nn = needName(); if (nn) return msg.replaceChildren(nn);
      const u = update();
      if (!u) return err(msg, 'Pick the tier for this vendor first.');
      const { g, coi, result, nm } = u;
      if (!coi.insuredName) return err(msg, 'Enter the named insured from the COI.');
      await S.writeEvent(v.handle, { type: 'coi-checked', at: nowIso(), vendorId: v.id, by: by(), groupId: g.id, groupLabel: g.label,
        requirementsVersion: state.req.version || 0, coi, result, nameMatch: { result: nm.result, ok: nm.ok, text: nm.text, legalName: l.legalName || '', dba: l.dba || '' } });
      state.msg = [result.overall === 'pass' && nm.ok ? 'ok' : 'warn', 'COI check saved: ' + R.RESULT_LABEL[result.overall].toLowerCase() + (nm.ok ? '.' : '. Named insured doesn\'t match the W-9.')];
      openVendor(v.id);
    } }, 'Save COI check');

    box.addEventListener('input', update);
    box.addEventListener('change', update);
    pick.addEventListener('change', buildLines);
    box.replaceChildren(h('div', { class: 'grid2' },
        h('div', { class: 'field' }, h('label', { for: 'coi-insured' }, 'Named insured on the COI'), insured),
        h('div', { class: 'field' }, h('label', { for: 'coi-group' }, 'Requirements to check against'), pick, fromInvite, tierGuide(pick, groups, 'coi-tier')),
        h('div', { class: 'field' }, h('label', { for: 'coi-date' }, 'Checked on'), checkedOn)),
      h('p', { class: 'small mute' }, 'W-9 legal name: ' + (l.legalName || 'none on file yet') + (l.dba ? '. DBA: ' + l.dba : '') +
        '. A COI has no tax ID box, so the check compares names. The full tax ID stays on the W-9.'),
      sampleNote, lineBox, live, msg, h('div', { class: 'row' }, save));
    buildLines();
  }

  /* Numbers from earlier records only: the invite, earlier submissions. Never the newest submission. */
  function numbersOnFile(v) {
    const out = [];
    const imports = v.events.filter(e => e.type === 'submission-imported');
    for (const e of imports.slice(0, -1)) {
      const s = e.summary || {};
      if (s.bankingPhone) out.push({ number: s.bankingPhone, from: 'banking contact, ' + e.received });
      if (s.phone) out.push({ number: s.phone, from: 'main contact, ' + e.received });
    }
    const seen = new Set();
    return out.filter(n => !seen.has(n.number) && seen.add(n.number));
  }

  function documentsCard(v) {
    const list = h('ul', { class: 'small' });
    (async () => {
      try {
        const d = await v.handle.getDirectoryHandle('documents');
        const names = await S.listNames(d);
        list.replaceChildren(...(names.length ? names.map(n => h('li', {}, h('button', { class: 'linkish', onclick: async () => saveBlob(await S.readBytes(d, n.name), n.name) }, n.name))) : [h('li', { class: 'mute' }, 'None yet.')]));
      } catch (e) { list.replaceChildren(h('li', { class: 'mute' }, 'None yet.')); }
    })();
    return h('div', { class: 'card more' }, h('h3', {}, 'Documents'), list, h('p', { class: 'small mute' }, 'The full tax ID is only on the attached W-9. The records keep the last 4 digits.'));
  }

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
  async function saveVendorFile(v) {
    const s = v.summary, l = s.latest || {};
    const rows = [['Vendor ID', s.id], ['Name', s.name], ['Type', V.TYPE_LABEL[s.type]], ['Status', V.STATUS_LABEL[s.status]], ['Folder', v.folder],
      ['Legal name', l.legalName], ['Tax ID', l.tinType ? l.tinType.toUpperCase() + ' ending ' + l.tinLast4 : ''], ['Payment', l.bankLast4 ? l.bankName + ' ending ' + l.bankLast4 : l.paymentMethod]];
    const html = '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'"><title>Vendor File ' + esc(s.id) + '</title>' +
      '<style>body{font:14px/1.5 system-ui,sans-serif;color:#1c2733;max-width:820px;margin:24px auto;padding:0 16px}th,td{text-align:left;vertical-align:top;padding:6px 8px;border-bottom:1px solid #d5dbe1}th{color:#4f5b67}<\/style></head><body>' +
      (state.mode === 'demo' ? '<p><b>SAMPLE. Made-up data, not a real record.</b></p>' : '') +
      '<h1>Vendor File: ' + esc(s.id + ' ' + s.name) + '</h1><p>Made by Vendor Intake on ' + esc(fmtDate(nowIso())) + '. Rebuilt from the dated records in this folder; do not edit.</p><table>' +
      rows.filter(r => r[1]).map(([k, val]) => '<tr><th>' + esc(k) + '</th><td>' + esc(val) + '</td></tr>').join('') + '</table><h2>Every record</h2><table>' +
      s.history.map(e => '<tr><td>' + esc(fmtDate(e.at)) + '</td><td>' + esc(e.text) + '</td><td>' + esc(e.by) + '</td></tr>').join('') +
      '</table><p>Not legal, tax or insurance advice.</p></body></html>';
    await S.writeBytes(v.handle, 'Vendor File.html', new TextEncoder().encode(html));
    state.msg = ['ok', 'Saved Vendor File.html in ' + v.folder + '/' + v.dirName + '.'];
    openVendor(v.id);
  }

  /* ---------- agreements ---------- */
  async function agreements() {
    const seq = state.seq;
    state.agreements = await S.loadAgreements(state.root);
    if (seq !== state.seq) return;
    const A = state.agreements.agreements;
    const name = h('input', { type: 'text', id: 'ag-name', maxlength: '120' });
    const which = h('select', { id: 'ag-which' }, h('option', { value: '' }, 'A new document'), A.map(a => h('option', { value: a.id }, 'New version of ' + a.name)));
    const file = h('input', { type: 'file', id: 'ag-file', accept: '.pdf,.txt,application/pdf,text/plain' });
    const text = h('textarea', { id: 'ag-text', rows: '6', placeholder: 'Or paste the text here' });
    const box = h('div');
    which.addEventListener('change', () => { const a = A.find(x => x.id === which.value); if (a) name.value = a.name; });
    render(flash(), h('div', { class: 'card', style: 'max-width:860px' },
      h('h1', {}, 'Agreements'),
      h('p', { class: 'mute' }, 'Your own documents, like terms, indemnity or site safety rules, as PDF or text. Vendors read each one and check a box. The record keeps the version and a check code, so you can prove which version they agreed to.'),
      h('div', { class: 'banner info' }, 'The built-in master indemnification stays off until an attorney has reviewed it. Upload your own documents here. Not legal advice.'),
      A.length ? h('table', { id: 'ag-list' }, h('thead', {}, h('tr', {}, h('th', {}, 'Document'), h('th', {}, 'Version'), h('th', {}, 'Saved'), h('th', {}, 'Check code'))),
        h('tbody', {}, A.map(a => h('tr', {}, h('td', {}, a.name, ' ', chip(a.kind.toUpperCase(), '')), h('td', {}, String(a.version)), h('td', { class: 'small' }, fmtDate(a.savedAt) + ', ' + a.savedBy.name), h('td', { class: 'small' }, Z.checkCode(a.sha256))))))
        : h('p', { class: 'mute' }, 'No agreements yet. Vendor forms will skip the Agreements step until you add one.'),
      h('h3', { style: 'margin-top:14px' }, 'Add or update'),
      needName(), box,
      h('div', { class: 'grid2' },
        h('div', { class: 'field' }, h('label', { for: 'ag-which' }, 'This is'), which),
        h('div', { class: 'field' }, h('label', { for: 'ag-name' }, 'Document name'), name)),
      h('div', { class: 'field' }, h('label', { for: 'ag-file' }, 'PDF or text file'), file),
      h('div', { class: 'field' }, h('label', { for: 'ag-text' }, 'Text'), text),
      h('p', { class: 'small mute' }, 'Changing a document flags vendors who agreed to the old version. Older versions stay in the agreements folder.'),
      h('div', { class: 'row' }, backLink(),
        h('button', { class: 'btn pri', id: 'ag-save', onclick: async () => {
          if (!person().name) return err(box, 'Add your name in Settings first.');
          if (!name.value.trim()) return err(box, 'Enter the document name.');
          let data, kind;
          const f = file.files && file.files[0];
          if (f) {
            if (f.size > 5 * 1024 * 1024) return err(box, 'Keep agreements under 5 MB so the vendor form stays small.');
            data = new Uint8Array(await f.arrayBuffer());
            kind = /\.pdf$/i.test(f.name) || f.type === 'application/pdf' ? 'pdf' : 'text';
            if (kind === 'pdf' && Z.text(data.slice(0, 5)) !== '%PDF-') return err(box, 'That file is not a PDF.');
          } else if (text.value.trim()) { data = new TextEncoder().encode(text.value); kind = 'text'; }
          else return err(box, 'Choose a file or paste the text.');
          const id = which.value || V.safeName(name.value, 40).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'agreement';
          if (!which.value && A.some(a => a.id === id)) return err(box, 'There is already a document with that name. Pick "New version of" instead.');
          try {
            const doc = await S.saveAgreement(state.root, state.agreements, { id, name: name.value.trim(), kind }, data, by());
            state.agreements = doc;
            state.msg = ['ok', name.value.trim() + ' saved as version ' + doc.agreements.find(a => a.id === id).version + '.'];
            agreements();
          } catch (e) { err(box, e.message); }
        } }, 'Save document'))));
  }

  /* ---------- register ---------- */
  async function buildRegister() {
    await loadVendors();
    const rows = V.registerRows(state.list.vendors.map(v => v.summary), state.agreements.agreements);
    const note = 'Rebuilt by Vendor Intake on ' + fmtDate(nowIso()) + ' from the vendor folders. Do not type in it; changes here are overwritten.';
    const lead = state.mode === 'demo' ? [['SAMPLE. Made-up data, not a real record.'], [note]] : [[note]];
    return X.xlsx([{ name: 'Vendors', rows: lead.concat([V.REGISTER_HEAD], rows, [[], ['Not legal, tax or insurance advice.']]), head: [lead.length],
      widths: [10, 28, 18, 18, 18, 14, 26, 16, 22, 8, 8, 8, 10, 18, 8, 10, 12, 14, 10, 28] }]);
  }
  async function writeRegisterQuietly() {
    try { await S.writeTop(state.root, null, 'Vendor Register.xlsx', await buildRegister()); }
    catch (e) { state.registerError = e.message; }
  }
  async function rebuildRegister() {
    const bytes = await buildRegister();
    try {
      await S.writeTop(state.root, null, 'Vendor Register.xlsx', bytes);
      state.msg = ['ok', 'Vendor Register.xlsx rebuilt in the records folder.'];
    } catch (e) {
      state.msg = ['bad', 'Could not save Vendor Register.xlsx. If it is open in Excel, close it and try again. ' + e.message];
    }
    if (state.mode === 'demo') saveBlob(bytes, 'Vendor Register (demo).xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    show('home');
  }

  /* ---------- demo vendors: made-up data only ---------- */
  async function seedDemo() {
    const who = { name: 'Jane Doe', title: 'Office Manager' };
    const daysAgo = n => new Date(Date.now() - n * 86400000).toISOString();
    const make = async (id, vendorName, vendorType, invitedDaysAgo) => S.createVendor(state.root, { type: 'invited', at: daysAgo(invitedDaysAgo), vendorId: id, vendorName, vendorType,
      vendorEmail: 'office@' + vendorName.toLowerCase().replace(/[^a-z]+/g, '') + '.example', by: who, formId: id + '-demo', formFile: '', passphrase: 'DEMO-DEMO-DEMO', requirementsVersion: 0, agreementsVersion: 0 });
    const sub = (name, bankName, last4, bankingPhone) => ({ legalName: name, dba: '', entityType: 'llc', stateOfFormation: 'CA', email: 'office@sample.example', phone: '(555) 010-0110',
      bankingPhone, tinType: 'ein', tinLast4: '0000', paymentMethod: 'ach', bankName, bankLast4: last4, agreements: [], signedBy: 'Joe Sample', signedAt: daysAgo(3) });
    await make('V-0001', 'Sample HVAC Co', 'service-provider', 20);
    let v = (await findVendor('V-0001'));
    await S.writeEvent(v.handle, { type: 'submission-imported', at: daysAgo(12), vendorId: 'V-0001', by: who, file: '', jsonFile: '', checkCode: '0000 0000 0000 0000', filesMatched: 3, received: daysAgo(12).slice(0, 10), summary: sub('Sample HVAC Co', 'Sample Bank', '4417', '(555) 010-0111') });
    await S.writeEvent(v.handle, { type: 'submission-imported', at: daysAgo(1), vendorId: 'V-0001', by: who, file: '', jsonFile: '', checkCode: '1111 1111 1111 1111', filesMatched: 3, received: daysAgo(1).slice(0, 10),
      summary: sub('Sample HVAC Co', 'Other Sample Bank', '9032', '(555) 010-0199'), bankChanged: true, bankFrom: { bankName: 'Sample Bank', last4: '4417' }, bankTo: { bankName: 'Other Sample Bank', last4: '9032' } });
    await settle(await findVendor('V-0001'));
    await make('V-0002', 'Sample Landscaping', 'service-provider', 41);
    await make('V-0003', 'Sample Freight LLC', 'motor-carrier', 9);
    v = await findVendor('V-0003');
    await S.writeEvent(v.handle, { type: 'submission-imported', at: daysAgo(4), vendorId: 'V-0003', by: who, file: '', jsonFile: '', checkCode: '2222 2222 2222 2222', filesMatched: 2, received: daysAgo(4).slice(0, 10), summary: sub('Sample Freight LLC', 'Sample Bank', '1200', '(555) 010-0150') });
    await S.writeEvent(v.handle, { type: 'review-started', at: daysAgo(2), vendorId: 'V-0003', by: who });
    /* A made-up COI with a cargo limit under the minimum and a named insured that's a different company type than the W-9. */
    const mc = state.req.groups.find(g => g.id === 'motor-carrier');
    if (mc) {
      const yr = new Date(Date.now() + 200 * 86400000).toISOString().slice(0, 10), am = { rating: 'A', size: 'VIII' };
      const coi = { insuredName: 'Sample Freight Inc', checkedOn: daysAgo(1).slice(0, 10), policies: {
        auto: { carrier: 'Sample Mutual', amBest: am, expires: yr, limits: { 'combined-single-limit': 1000000 } },
        cgl: { carrier: 'Sample Mutual', amBest: am, expires: yr, limits: { 'each-occurrence': 1000000, 'general-aggregate': 2000000, 'products-completed-ops-aggregate': 2000000 } },
        'wc-el': { carrier: 'Sample Comp Co', amBest: am, expires: yr, limits: { 'el-each-accident': 1000000, 'el-disease-each-employee': 1000000, 'el-disease-policy-limit': 1000000 } },
        cargo: { carrier: 'Sample Cargo Co', amBest: am, expires: yr, limits: { 'cargo-per-load': 50000 } },
        pollution: { applies: false }, umbrella: { applies: false, limits: {} } },
        conditions: Object.fromEntries((mc.conditions || []).filter(c => c.required && !c.amBest).map(c => [c.id, c.noticeDays != null ? c.noticeDays : true])) };
      const nm = V.nameMatch(coi.insuredName, 'Sample Freight LLC', '');
      await S.writeEvent(v.handle, { type: 'coi-checked', at: daysAgo(1), vendorId: 'V-0003', by: who, groupId: mc.id, groupLabel: mc.label, requirementsVersion: state.req.version || 0,
        coi, result: R.evaluateCoi(mc, coi), nameMatch: { result: nm.result, ok: nm.ok, text: nm.text, legalName: 'Sample Freight LLC', dba: '' } });
    }
    await settle(await findVendor('V-0003'));
    await make('V-0004', 'Sample Brokerage Co', 'broker-forwarder', 2);
    /* A high-hazard vendor the site needs, short on liability limits even with its $1M umbrella. Its exception goes to the sample approver. */
    await make('V-0005', 'Sample Electric Co', 'service-provider', 8);
    v = await findVendor('V-0005');
    await S.writeEvent(v.handle, { type: 'submission-imported', at: daysAgo(5), vendorId: 'V-0005', by: who, file: '', jsonFile: '', checkCode: '3333 3333 3333 3333', filesMatched: 4, received: daysAgo(5).slice(0, 10), summary: sub('Sample Electric Co', 'Sample Bank', '5521', '(555) 010-0160') });
    await S.writeEvent(v.handle, { type: 'review-started', at: daysAgo(3), vendorId: 'V-0005', by: who });
    const t3 = state.req.groups.find(g => g.id === 'service-provider-tier-3');
    if (t3) {
      const yr = new Date(Date.now() + 250 * 86400000).toISOString().slice(0, 10), am = { rating: 'A', size: 'VIII' };
      const coi = { insuredName: 'Sample Electric Co', checkedOn: daysAgo(2).slice(0, 10), policies: {
        cgl: { carrier: 'Sample Mutual', amBest: am, expires: yr, limits: { 'each-occurrence': 1000000, 'general-aggregate': 2000000, 'products-completed-ops-aggregate': 2000000 } },
        auto: { carrier: 'Sample Mutual', amBest: am, expires: yr, limits: { 'combined-single-limit': 1000000 } },
        'wc-el': { carrier: 'Sample Comp Co', amBest: am, expires: yr, limits: { 'el-each-accident': 1000000, 'el-disease-each-employee': 1000000, 'el-disease-policy-limit': 1000000 } },
        umbrella: { applies: true, carrier: 'Sample Mutual', amBest: am, expires: yr, limits: { 'each-occurrence': 1000000 } },
        professional: { applies: false, limits: {} }, pollution: { applies: false, limits: {} }, cyber: { applies: false, limits: {} } },
        conditions: Object.fromEntries((t3.conditions || []).filter(c => c.required && !c.amBest).map(c => [c.id, c.noticeDays != null ? c.noticeDays : true])) };
      const nm = V.nameMatch(coi.insuredName, 'Sample Electric Co', '');
      await S.writeEvent(v.handle, { type: 'coi-checked', at: daysAgo(2), vendorId: 'V-0005', by: who, groupId: t3.id, groupLabel: t3.label, requirementsVersion: state.req.version || 0,
        coi, result: R.evaluateCoi(t3, coi), nameMatch: { result: nm.result, ok: nm.ok, text: nm.text, legalName: 'Sample Electric Co', dba: '' } });
    }
    await settle(await findVendor('V-0005'));
    /* A sample approver, so the demo shows an exception going up. Only when the company hasn't set its own. */
    let routed = '';
    if (!((state.settings.approvals || {}).approvers || []).length) {
      state.settings = await S.writeSettings(state.root, Object.assign({}, state.settings, {
        approvals: Object.assign({ exceptionApprovers: 1, tier3SecondSignoff: false }, state.settings.approvals, { approvers: [{ title: 'Vice President of Operations' }] }) }));
      routed = ' Exceptions now go to a sample Vice President of Operations; change that in Settings.';
    }
    state.msg = ['ok', 'Added five made-up vendors.' + routed];
    show('home');
  }

  return { home, invite, import: importScreen, vendor: openVendor, agreements, loadVendors, leaveVendor, buildRegister, openSubmission };
};
