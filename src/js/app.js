/* Vendor Intake reviewer app, build step 2:
   records folder, settings, insurance requirements editor and invite gate (slice 1),
   plus vendor screens from vendors-app.js (slice 2). */
(function () {
  'use strict';
  const R = window.VIRules, S = window.VIStore;
  const SAMPLE = JSON.parse(document.getElementById('sample-requirements').textContent);
  const TYPE_LABEL = { 'service-provider': 'Service providers', 'motor-carrier': 'Motor carriers', 'broker-forwarder': 'Brokers and forwarders' };
  const STATUS_CHIP = { sample: ['Sample', 'warn'], accepted: ['Accepted', 'ok'], edited: ['Edited', 'ok'], 'not-required': ['Not required', ''] };
  const REQ_LABEL = { always: 'Always', 'if-applicable': 'If applicable', 'not-required': 'Not required' };
  const WHEN_LABEL = { 'vehicles-on-site': 'vehicles on site', 'design-or-advice': 'design or advice', hazmat: 'hauls hazmat',
    'environmental-work': 'hazmat or environmental work', 'sensitive-data': 'sensitive data or IT access', employees: 'has employees', 'drives-for-work': 'drives for work' };

  const state = { sampleReq: SAMPLE, root: null, mode: null, settings: null, req: null, versions: [], view: 'home', groupId: null, work: null, base: null, msg: null,
    list: null, agreements: { version: 0, agreements: [] }, tab: '1 New', search: '' };
  const app = document.getElementById('app');

  /* ---------- tiny DOM helper (no innerHTML with data) ---------- */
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
  function chip(text, cls) { return h('span', { class: 'chip ' + (cls || '') }, text); }
  function clone(x) { return JSON.parse(JSON.stringify(x)); }
  function render(...nodes) { app.replaceChildren(...nodes.flat(Infinity).filter(n => n != null && n !== false)); window.scrollTo(0, 0); }
  /* Phones show each table row as a card (see the phone rules in app.css). Each cell is given its column name,
     so the card can say which value is which. A cell that spans columns, or is marked cell-title, stays unlabeled. */
  function labelCells(root) {
    for (const t of root.querySelectorAll('table')) {
      const heads = [...t.querySelectorAll('thead th')].map(th => th.textContent.trim());
      if (!heads.length) continue;
      for (const tr of t.querySelectorAll('tbody tr')) {
        let col = 0;
        for (const td of tr.children) {
          const span = Number(td.getAttribute('colspan')) || 1;
          if (span === 1 && td.tagName === 'TD' && heads[col] && !td.hasAttribute('data-label') && !td.classList.contains('cell-title')) td.setAttribute('data-label', heads[col]);
          col += span;
        }
      }
    }
  }
  new MutationObserver(() => labelCells(app)).observe(app, { childList: true, subtree: true });
  /* Each person types their name once per computer. No accounts (brief 9b). */
  /* A browser set to block site data refuses localStorage outright. What could not be saved is kept for this tab. */
  const unsaved = {};
  function recall(key) {
    if (key in unsaved) return unsaved[key];
    try { return localStorage.getItem(key); } catch (e) { return null; }
  }
  function remember(key, value) {
    try { localStorage.setItem(key, value); delete unsaved[key]; } catch (e) { unsaved[key] = value; }
  }
  function device() {
    let d = recall('vi.device');
    if (!d) { d = Array.from(crypto.getRandomValues(new Uint8Array(6)), b => b.toString(16).padStart(2, '0')).join(''); remember('vi.device', d); }
    return d;
  }
  function me() {
    let p; try { p = JSON.parse(recall('vi.me')) || {}; } catch { p = {}; }
    return { name: p.name || '', title: p.title || '', role: p.role || 'reviewer', device: device() };
  }
  function setMe(p) { const cur = me(); remember('vi.me', JSON.stringify({ name: p.name, title: p.title, role: p.role || cur.role })); }
  function fmtDate(iso) { return iso ? new Date(iso).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' }) : ''; }

  /* ---------- start ---------- */
  const FROM_FILE = location.protocol === 'file:';   // opened from a file on disk: the browser gives the page no private storage
  /* Away from this computer, plain http is not a secure page: no hashing, no folders, no storage. Nothing in the app can work there. */
  const INSECURE = !(window.crypto && crypto.subtle);
  const NEEDS_SECURE = 'This page was loaded over plain http, where browsers switch off what Vendor Intake needs. Open the downloaded file from your computer, or serve it over https.';
  /* True when the demo cannot be kept in the browser. Reading the localStorage property creates nothing; a browser set to block site data refuses it. */
  const TAB_ONLY = FROM_FILE || !(navigator.storage && navigator.storage.getDirectory) || (() => { try { void window.localStorage; return false; } catch (e) { return true; } })();
  const DISCLAIMER = 'Vendor Intake walks you through a typical vendor review. Set it up to fit your business. Every business has its own risk appetite, so the final call is always yours.';
  function startScreen(error) {
    document.getElementById('nav').hidden = true;
    document.getElementById('menu-btn').hidden = true;
    const canPick = typeof window.showDirectoryPicker === 'function';
    render(h('div', { class: 'card', style: 'max-width:640px;margin:40px auto' },
      h('div', { class: 'banner info', id: 'disclaimer' }, DISCLAIMER),
      h('h1', {}, 'Open your records folder'),
      h('p', { class: 'mute' }, 'Vendor Intake keeps every record in a folder on your computer or shared drive. Nothing is sent anywhere. Several people can open the same folder.'),
      INSECURE ? h('div', { class: 'banner bad', id: 'insecure' }, NEEDS_SECURE) : error ? h('div', { class: 'banner bad' }, error) : null,
      INSECURE || canPick ? null : h('div', { class: 'banner warn' }, 'This browser cannot open folders. Use Chrome or Edge on a computer, or try the demo.'),
      h('div', { class: 'row' },
        h('button', { class: 'btn pri', id: 'pick', disabled: INSECURE || !canPick, onclick: pickFolder }, 'Choose records folder'),
        h('button', { class: 'btn', id: 'demo', disabled: INSECURE, onclick: startDemo }, 'Try the demo')),
      INSECURE ? null : h('p', { class: 'small mute', id: 'demo-note', style: 'margin-top:12px' }, TAB_ONLY
        ? 'Demo keeps made-up records in this tab only. Closing or reloading this tab clears them.'
        : 'Demo keeps made-up records in this browser only. Clearing site data erases them.')));
  }

  async function pickFolder() {
    try {
      const root = await window.showDirectoryPicker({ id: 'vendor-intake', mode: 'readwrite' });
      const perm = await root.requestPermission({ mode: 'readwrite' });
      if (perm !== 'granted') return startScreen('Vendor Intake needs permission to save in that folder.');
      await openRoot(root, 'folder');
    } catch (e) {
      if (e && e.name === 'AbortError') return;
      startScreen('Could not open that folder: ' + e.message);
    }
  }

  /* The demo keeps its records in the browser's private storage. A page opened from a file on disk
     gets none (the browser refuses with a SecurityError), and neither does a browser set to block
     site data. There the demo runs in memory and lasts until the tab is closed or reloaded.
     Resolves to null in those cases. If the storage is there but will not open (damaged, or
     locked by the browser), that is passed on in plain words, so the user is told instead of
     being shown an empty demo over records that still exist. */
  async function privateDemoFolder() {
    if (!(navigator.storage && navigator.storage.getDirectory)) return null;
    try { return await (await navigator.storage.getDirectory()).getDirectoryHandle('Vendor Records (demo)', { create: true }); }
    catch (e) {
      if (e && e.name === 'SecurityError') return null;
      throw new Error('this browser could not open its storage for this page, so nothing was changed. Restart the browser and try again. (Browser message: ' + (e && e.message) + ')');
    }
  }
  let memDemo = null;
  async function startDemo() {
    if (INSECURE) return startScreen();   // the start screen says why; reached by ?demo
    try {
      const kept = await privateDemoFolder();
      state.memoryDemo = !kept;
      await openRoot(kept || memDemo || (memDemo = window.VIMemFolder.create('Vendor Records (demo)')), 'demo');
    } catch (e) {
      state.root = null; state.mode = null; state.memoryDemo = false;
      document.getElementById('folder').textContent = '';
      startScreen('Could not start the demo: ' + e.message);
    }
  }

  async function openRoot(root, mode) {
    state.root = root; state.mode = mode;
    if (mode !== 'demo') state.memoryDemo = false;
    if (await S.isRecordsFolder(root)) {
      state.settings = await S.readSettings(root);
      await S.initFolder(root, state.settings);
      await reloadRequirements();
      show('home');
    } else {
      setupScreen();
    }
    document.getElementById('folder').textContent = mode !== 'demo' ? 'Folder: ' + root.name : state.memoryDemo ? 'Demo records (this tab only)' : 'Demo records (this browser only)';
  }

  /* ---------- first-time setup (mockup C1) ---------- */
  function setupScreen() {
    const p = me();
    const f = {
      company: h('input', { type: 'text', id: 'company', autocomplete: 'organization' }),
      state: h('input', { type: 'text', id: 'state', maxlength: '2', placeholder: 'CA' }),
      name: h('input', { type: 'text', id: 'me-name', value: p.name }),
      title: h('input', { type: 'text', id: 'me-title', value: p.title }),
      role: h('select', { id: 'me-role' }, h('option', { value: 'reviewer' }, 'Reviewer'), h('option', { value: 'approver' }, 'Approver (signs exceptions, can take over a review)')),
      cEmail: h('input', { type: 'email', id: 'contact-email', placeholder: 'ap@yourcompany.com' }),
      cPhone: h('input', { type: 'tel', id: 'contact-phone', placeholder: '(555) 010-0100' }),
      types: Object.keys(TYPE_LABEL).map(t => h('input', { type: 'checkbox', value: t, checked: true, id: 'type-' + t })),
      fmcsa: h('input', { type: 'checkbox', id: 'fmcsa' }),
      track: h('input', { type: 'checkbox', id: 'track-all' })
    };
    const err = h('div');
    render(h('div', { class: 'card', style: 'max-width:720px;margin:20px auto' },
      h('h1', {}, 'Set up this records folder'),
      h('p', { class: 'mute' }, 'This creates settings.json and the folders Vendor Intake uses. You can change all of it later in Settings.'),
      state.mode === 'demo' && state.memoryDemo ? h('div', { class: 'banner info', id: 'memory-demo' },
        (FROM_FILE ? 'You opened Vendor Intake from a file on your computer' : 'This browser gave the page no storage of its own') + ', so this demo lives in this tab only. Closing or reloading this tab clears it.') : null,
      err,
      h('div', { class: 'grid2' },
        h('div', { class: 'field' }, h('label', { for: 'company' }, 'Company name'), f.company),
        h('div', { class: 'field' }, h('label', { for: 'state' }, 'Home state (2 letters)'), f.state),
        h('div', { class: 'field' }, h('label', { for: 'me-name' }, 'Your name'), f.name),
        h('div', { class: 'field' }, h('label', { for: 'me-title' }, 'Your title'), f.title),
        h('div', { class: 'field' }, h('label', { for: 'me-role' }, 'Your role'), f.role),
        h('div', { class: 'field' }, h('label', { for: 'contact-email' }, 'Email vendors send their file to'), f.cEmail),
        h('div', { class: 'field' }, h('label', { for: 'contact-phone' }, 'Phone vendors call for the passphrase'), f.cPhone)),
      h('span', { class: 'lbl' }, 'Vendor types you screen'),
      f.types.map(cb => h('label', { class: 'check' }, cb, TYPE_LABEL[cb.value])),
      h('span', { class: 'lbl', style: 'margin-top:10px' }, 'Options (both off by default)'),
      h('label', { class: 'check' }, f.fmcsa, h('span', {}, 'FMCSA lookups for carriers and brokers. Not built yet; this only saves your choice.')),
      h('label', { class: 'check' }, f.track, h('span', {}, 'Track all policies for renewals, not only main coverage. Not built yet; this only saves your choice.')),
      h('div', { class: 'row', style: 'margin-top:12px' },
        h('button', { class: 'btn pri', id: 'create', onclick: async () => {
          const types = f.types.filter(c => c.checked).map(c => c.value);
          const st = f.state.value.trim().toUpperCase();
          const problems = [];
          if (!f.company.value.trim()) problems.push('Enter the company name.');
          if (!f.name.value.trim() || !f.title.value.trim()) problems.push('Enter your name and title. They go on every decision.');
          if (!types.length) problems.push('Pick at least one vendor type.');
          if (st && !/^[A-Z]{2}$/.test(st)) problems.push('State is two letters, like CA.');
          if (problems.length) return err.replaceChildren(h('div', { class: 'banner bad' }, problems.join(' ')));
          if (f.cEmail.value.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.cEmail.value.trim())) return err.replaceChildren(h('div', { class: 'banner bad' }, 'That email address does not look right.'));
          const person = { name: f.name.value.trim(), title: f.title.value.trim(), role: f.role.value };
          setMe(person);
          const company = Object.assign({ name: f.company.value.trim() }, st ? { state: st } : {});
          if (f.cEmail.value.trim()) company.contactEmail = f.cEmail.value.trim();
          if (f.cPhone.value.trim()) company.contactPhone = f.cPhone.value.trim();
          const settings = {
            schemaVersion: '1.0', kind: 'vendor-intake/settings', createdAt: new Date().toISOString(),
            company,
            vendorTypes: types, fmcsaLookups: f.fmcsa.checked, trackAllPolicies: f.track.checked,
            approvals: { exceptionApprovers: 1, tier3SecondSignoff: false, approvers: [] }, reviewers: [person]
          };
          const res = await S.initFolder(state.root, settings);
          state.settings = res.settings;
          await reloadRequirements();
          state.msg = ['ok', 'Records folder is ready. Next: decide your insurance requirements so you can invite vendors.'];
          show('requirements');
        } }, 'Create records folder'))));
  }

  /* ---------- navigation ---------- */
  document.getElementById('nav').addEventListener('click', e => {
    const v = e.target.closest('button[data-view]');
    if (v) { setMenu(false); guardLeave(() => show(v.dataset.view)); }
  });
  /* Phones: the screen list sits behind a Menu button (it shows only on small screens). */
  function setMenu(open) {
    document.body.classList.toggle('menu-open', open);
    document.getElementById('menu-btn').setAttribute('aria-expanded', open ? 'true' : 'false');
  }
  document.getElementById('menu-btn').addEventListener('click', () => setMenu(!document.body.classList.contains('menu-open')));
  function guardLeave(go) {
    if (state.work && dirty() && !confirm('You have unsaved changes to these requirements. Leave without saving?')) return;
    state.work = null; go();
  }
  function show(view) {
    if (state.view === 'vendor' && view !== 'vendor' && screens) { const leave = screens.leaveVendor; state.view = view; return leave(() => show(view)); }
    state.view = view;
    state.seq = (state.seq || 0) + 1;   // screens that load files render only if no newer screen was asked for
    const nav = document.getElementById('nav'); nav.hidden = false;
    document.getElementById('menu-btn').hidden = false;
    for (const b of nav.querySelectorAll('button')) b.classList.toggle('on', b.dataset.view === view);
    const run = (p) => Promise.resolve(p).catch(e => render(h('div', { class: 'banner bad', role: 'alert' }, 'Something went wrong: ' + e.message), h('button', { class: 'btn', onclick: () => show('home') }, 'Back to vendors')));
    if (view === 'home') run(screens.home());
    else if (view === 'invite') run(screens.invite());
    else if (view === 'import') run(screens.import());
    else if (view === 'agreements') run(screens.agreements());
    else if (view === 'requirements') requirementsScreen();
    else if (view === 'work-setup') workSetup.screen();
    else if (view === 'help') help.screen();
    else settingsScreen();
  }
  function flash() {
    if (!state.msg) return null;
    const [cls, text] = state.msg; state.msg = null;
    return h('div', { class: 'banner ' + cls, role: 'status' }, text);
  }

  async function reloadRequirements() {
    state.req = await S.loadCurrentRequirements(state.root, SAMPLE);
    state.versions = await S.listVersions(state.root);
  }

  /* ---------- setup: kind of work, risk level, slider limits (board S1-Setup) ---------- */
  const workSetup = window.VISetupScreen({ state, h, chip, render, show, flash, me, S, TYPE_LABEL });
  function setupLine() {
    const w = state.settings.work && window.VISetup.workType(state.settings.work.type);
    if (!w) return h('div', { class: 'banner info', id: 'setup-invite' }, 'New here? Start from the kind of work your company does, and get suggested limits to look over. ',
      h('button', { class: 'btn', id: 'open-setup', onclick: () => guardLeave(() => show('work-setup')) }, 'Start from your kind of work'));
    return h('p', { class: 'small mute', id: 'setup-summary' }, 'Kind of work: ' + w.label + ', risk level ' + window.VISetup.RISK_LABEL[w.risk].toLowerCase() + '. ',
      h('button', { class: 'linkish', id: 'open-setup', onclick: () => guardLeave(() => show('work-setup')) }, 'Change it in Setup'));
  }

  /* ---------- requirements editor (mockup B1) ---------- */
  function visibleGroups() { return state.req.groups.filter(g => state.settings.vendorTypes.includes(g.vendorType)); }

  function dirty() { return state.work && JSON.stringify(state.work) !== JSON.stringify(state.base); }

  function requirementsScreen() {
    const groups = visibleGroups();
    if (!state.groupId || !groups.some(g => g.id === state.groupId)) state.groupId = groups[0].id;
    const g = state.req.groups.find(x => x.id === state.groupId);
    state.base = clone(g);
    state.work = clone(g);
    /* Weak or worse samples are not prefilled (rubric, brief section 14). */
    if (g.status === 'sample') for (const l of state.work.lines) if (l.score && !R.prefillAllowed(l.score))
      for (const lim of l.limits) { lim.target = null; lim.minimum = null; }
    state.base = clone(state.work);
    /* Limits filled in from Setup wait here until someone saves them. */
    const draft = state.setupDrafts && state.setupDrafts[g.id];
    if (draft) state.work = window.VISetup.applyChanges(state.work, draft);

    const list = h('div', { class: 'groups' }, groups.map(x => {
      const [t, c] = STATUS_CHIP[x.status];
      return h('button', { class: x.id === g.id ? 'on' : '', 'data-group': x.id,
        onclick: () => guardLeave(() => { state.groupId = x.id; requirementsScreen(); }) }, h('span', {}, x.label), chip(t, c),
        state.setupDrafts && state.setupDrafts[x.id] ? chip('From Setup', 'warn') : null);
    }));

    const ver = state.req.version;
    render(
      flash(),
      h('h1', {}, 'Insurance requirements'),
      setupLine(),
      h('div', { class: 'banner info' }, state.req.notice),
      h('p', { class: 'small mute' }, ver ? `Version ${ver}, saved ${fmtDate(state.req.savedAt)} by ${state.req.savedBy.name}, ${state.req.savedBy.title}.` : 'Shipped samples. Nothing saved yet.'),
      h('div', { class: 'split' },
        h('div', {}, list, historyCard()),
        groupEditor(g)));
  }

  function scoreBadge(score, basis) {
    if (basis === 'author-opinion') return h('span', { class: 'score', title: "No government or university source gives this. It's RaxaRisk's opinion; set your own." }, chip('RaxaRisk opinion', ''));
    if (!score) return h('span', { class: 'score mute' }, 'Company sets');
    const cls = { strong: 'ok', good: 'ok', fair: 'warn', weak: 'bad', 'dont-ship': 'bad' }[score.band || R.band(score.total)];
    return h('span', { class: 'score', title: `Authority ${score.authority}/4, currency ${score.currency}/2, consensus ${score.consensus}/2, fit ${score.fit}/2${score.capped ? ', capped at 6 (industry sources only)' : ''}. Checked ${score.checkedOn}.` },
      chip(`${score.total}/10 ${R.BAND_LABEL[score.band || R.band(score.total)]}`, cls));
  }

  function moneyInput(lim, field, id) {
    const input = h('input', { type: 'text', class: 'money', id, inputmode: 'decimal', value: R.money(lim[field]), 'aria-label': lim.label + ' ' + field });
    input.addEventListener('change', () => {
      const v = R.parseMoney(input.value);
      input.classList.toggle('bad', Number.isNaN(v));
      if (Number.isNaN(v)) return;
      /* Minimum follows the target while the two are the same (the default). */
      const follow = field === 'target' && (lim.minimum == null || lim.minimum === lim.target);
      lim[field] = v;
      input.value = R.money(v);
      if (follow) {
        lim.minimum = v;
        const m = document.getElementById(id.replace(/^t-/, 'm-'));
        if (m) { m.value = R.money(v); m.classList.remove('bad'); }
      }
      refreshFooter();
    });
    return input;
  }

  let refreshFooter = () => {};

  function groupEditor(g) {
    const w = state.work;
    const rows = [];
    w.lines.forEach((l, li) => {
      const reqSel = h('select', { 'aria-label': l.label + ' requirement', id: `req-${l.id}` },
        Object.entries(REQ_LABEL).map(([v, t]) => h('option', { value: v, selected: l.requirement === v ? true : null }, t)));
      reqSel.value = l.requirement;
      reqSel.addEventListener('change', () => {
        l.requirement = reqSel.value;
        if (l.requirement === 'if-applicable' && !l.appliesWhen) l.appliesWhen = state.base.lines[li].appliesWhen || 'design-or-advice';
        if (l.requirement !== 'if-applicable') delete l.appliesWhen;
        refreshFooter();
      });
      rows.push(h('tr', { class: 'line', 'data-line': l.id },
        h('td', { colspan: '2', class: 'cell-title' }, l.label, l.appliesWhen ? h('span', { class: 'small mute' }, ' (when ' + WHEN_LABEL[l.appliesWhen] + ')') : null,
          l.statutory ? h('span', { class: 'small mute' }, ' Statutory benefits plus:') : null),
        h('td', { 'data-label': 'Asked for' }, reqSel),
        h('td', {}),
        h('td', {}, scoreBadge(l.score, l.basis))));
      l.limits.forEach(lim => {
        rows.push(h('tr', { 'data-limit': `${l.id}.${lim.key}` },
          h('td', { class: 'cell-title sub' }, lim.label),
          h('td', { class: 'small mute' }, lim.sample.text),
          h('td', { class: 'num' }, moneyInput(lim, 'target', `t-${l.id}-${lim.key}`)),
          h('td', { class: 'num' }, moneyInput(lim, 'minimum', `m-${l.id}-${lim.key}`)),
          h('td', {})));
      });
      if (l.id === 'umbrella') {
        rows.push(h('tr', {}, h('td', { colspan: '5', class: 'small mute sub' },
          'Counts toward ', (l.umbrellaCountsToward || []).join(', ').toUpperCase() || 'nothing',
          '. Underlying schedule must list ', (l.underlyingMustList || []).join(', ').toUpperCase() || 'nothing', '. ', l.note || '')));
      }
    });

    const conds = w.conditions.map(c => {
      const cb = h('input', { type: 'checkbox', checked: c.required, id: `cond-${c.id}` });
      cb.addEventListener('change', () => { c.required = cb.checked; refreshFooter(); });
      let extra = '';
      if (c.noticeDays) extra = ` (${c.noticeDays} days)`;
      if (c.amBest) extra = ` (target ${c.amBest.target.rating} ${c.amBest.target.size}, minimum ${c.amBest.minimum.rating} ${c.amBest.minimum.size})`;
      return h('label', { class: 'check' }, cb, h('span', {}, c.label + extra, c.appliesTo ? h('span', { class: 'small mute' }, ' on ' + c.appliesTo.join(', ').toUpperCase()) : null,
        ' ', c.score || c.basis ? scoreBadge(c.score, c.basis) : null));
    });

    const p = me();
    const name = h('input', { type: 'text', id: 'dec-name', value: p.name });
    const title = h('input', { type: 'text', id: 'dec-title', value: p.title });
    const reason = h('input', { type: 'text', id: 'dec-reason', placeholder: 'Only for Not required' });
    const note = h('input', { type: 'text', id: 'dec-note', placeholder: 'Optional' });
    const problemsBox = h('div');
    const noneBox = h('div');
    const acceptBtn = h('button', { class: 'btn pri', id: 'accept' });
    const notReqBtn = h('button', { class: 'btn', id: 'not-required' }, 'Mark not required');

    refreshFooter = () => {
      const edited = dirty();
      acceptBtn.textContent = edited ? 'Save edits' : (g.status === 'sample' ? 'Accept samples as is' : 'Accept again');
      const tmp = Object.assign({}, state.req, { groups: [Object.assign({}, w, { status: 'accepted' })] });
      const probs = R.checkVersion(tmp);
      problemsBox.replaceChildren(...(probs.length ? [h('div', { class: 'banner bad', id: 'problems' }, h('b', {}, 'Fix before saving: '), probs.join(' '))] : []));
      acceptBtn.disabled = probs.length > 0;
      /* Requirements with every coverage off ask vendors for nothing. Say so here, where it is set. */
      noneBox.replaceChildren(...(window.VICoi.anyRequired(w) ? [] : [h('div', { class: 'banner info', id: 'asks-none', style: 'margin-top:10px' },
        'Every coverage is set to Not required, so these requirements ask vendors for no insurance. The endorsements and conditions below are not used.')]));
    };

    async function decide(status) {
      const who = { name: name.value.trim(), title: title.value.trim() };
      if (!who.name || !who.title) return problemsBox.replaceChildren(h('div', { class: 'banner bad' }, 'Enter your name and title. They are saved with this decision.'));
      if (status === 'not-required' && !reason.value.trim()) return problemsBox.replaceChildren(h('div', { class: 'banner bad' }, 'Give a reason for marking this not required.'));
      setMe(who);
      const at = new Date();
      const updated = clone(w);
      updated.status = status === 'not-required' ? 'not-required' : (dirty() ? 'edited' : 'accepted');
      updated.decidedBy = { name: who.name, title: who.title, at: at.toISOString() };
      if (status === 'not-required') updated.notRequiredReason = reason.value.trim(); else delete updated.notRequiredReason;
      const groups = state.req.groups.map(x => x.id === updated.id ? updated : x);
      const label = { accepted: 'Accepted', edited: 'Edited', 'not-required': 'Marked not required' }[updated.status];
      const fromSetup = !!(state.setupDrafts && state.setupDrafts[updated.id]) && status !== 'not-required';
      const doc = R.nextVersion(state.req, groups, who, note.value.trim() || `${label}${fromSetup ? ' from Setup' : ''}: ${updated.label}`, at);
      try {
        await S.saveRequirementsVersion(state.root, doc);
      } catch (e) {
        if (e.code === 'conflict') { await reloadRequirements(); state.work = null; state.msg = ['bad', e.message + ' Your changes were not saved.']; return requirementsScreen(); }
        throw e;
      }
      await reloadRequirements();
      state.work = null;
      const gate = R.inviteGate(state.req, updated.vendorType);
      let next = '';
      if (state.setupDrafts) {
        delete state.setupDrafts[updated.id];
        const left = (state.setupOrder || []).filter(id => state.setupDrafts[id]);
        if (left.length) { state.groupId = left[0]; next = ' Next from Setup: ' + state.req.groups.find(x => x.id === left[0]).label + '.'; }
      }
      state.msg = ['ok', `${label}: ${updated.label}. Saved as version ${doc.version}.` + (gate.open ? ` Invites unlocked for ${TYPE_LABEL[updated.vendorType].toLowerCase()}.` : '') + next];
      requirementsScreen();
    }
    acceptBtn.addEventListener('click', () => decide('accept'));
    notReqBtn.addEventListener('click', () => decide('not-required'));

    const [st, sc] = STATUS_CHIP[g.status];
    const draft = state.setupDrafts && state.setupDrafts[g.id];
    const editor = h('div', { class: 'card', id: 'editor' },
      h('div', { class: 'row', style: 'justify-content:space-between' }, h('h2', {}, g.label), chip(st, sc)),
      draft ? h('div', { class: 'banner warn', id: 'from-setup' }, h('b', {}, 'Filled in from Setup. '),
        workSetup.describeChanges(g, draft).join('; ') + '. Look it over, then press Save edits. Nothing counts until you save.') : null,
      g.decidedBy ? h('p', { class: 'small mute' }, `${st} by ${g.decidedBy.name}, ${g.decidedBy.title}, ${fmtDate(g.decidedBy.at)}.` + (g.notRequiredReason ? ' Reason: ' + g.notRequiredReason : '')) : null,
      h('p', { class: 'small mute' }, 'Target is what you ask every vendor for. Minimum accepted is the lowest you take. Between the two, the approver signs a business decision. Under the minimum fails. Type amounts like 1M, 500k or 250,000.'),
      h('p', { class: 'small mute' }, 'Main coverage for renewal dates: ', g.mainCoverages.join(', ').toUpperCase(),
        g.mainCoveragesIfDrives ? ', plus AUTO when the vendor drives as a main part of the work' : ''),
      h('p', { class: 'small mute' }, 'Short names like IU and UT are the public sources behind a sample. ',
        h('button', { class: 'linkish', id: 'see-sources', onclick: () => guardLeave(() => { state.helpTopic = 'sources'; state.helpQuery = ''; show('help'); }) }, 'See the sources')),
      h('table', { class: 'req-table' }, h('thead', {}, h('tr', {}, h('th', {}, 'Coverage'), h('th', {}, 'Sample'), h('th', {}, 'Target'), h('th', {}, 'Minimum accepted'), h('th', {}, 'Score'))),
        h('tbody', {}, rows)),
      noneBox,
      h('h3', { style: 'margin-top:14px' }, 'Endorsements and conditions'),
      conds,
      problemsBox,
      h('div', { class: 'foot' },
        h('div', { class: 'field' }, h('label', { for: 'dec-name' }, 'Your name'), name),
        h('div', { class: 'field' }, h('label', { for: 'dec-title' }, 'Your title'), title),
        h('div', { class: 'field' }, h('label', { for: 'dec-note' }, 'Note'), note),
        acceptBtn),
      h('div', { class: 'foot' },
        h('div', { class: 'field', style: 'flex:1' }, h('label', { for: 'dec-reason' }, 'Reason not required'), reason),
        notReqBtn));
    refreshFooter();
    return editor;
  }

  function historyCard() {
    return h('div', { class: 'card small', id: 'history' }, h('h3', {}, 'Saved versions'),
      state.versions.length ? h('p', { class: 'mute' }, `${state.versions.length} saved. Older versions are kept and never changed.`)
        : h('p', { class: 'mute' }, 'None yet. Each decision saves a new version.'),
      h('p', { class: 'mute' }, 'Files: rules/insurance-requirements/'));
  }

  /* ---------- settings ---------- */
  function settingsScreen() {
    const s = state.settings;
    const fmcsa = h('input', { type: 'checkbox', id: 's-fmcsa', checked: s.fmcsaLookups });
    const track = h('input', { type: 'checkbox', id: 's-track', checked: s.trackAllPolicies });
    /* Additional approvers: who exceptions go to, in order. The last one has the final say. */
    const apRows = h('div', { id: 's-approvers' });
    function apRow(a) {
      const title = h('input', { type: 'text', class: 'ap-title', value: (a && a.title) || '', placeholder: 'Title, like Vice President of Operations' });
      const name = h('input', { type: 'text', class: 'ap-name', value: (a && a.name) || '', placeholder: 'Name (optional)' });
      const row = h('div', { class: 'row ap-row' }, h('span', { class: 'ap-num small mute' }), title, name,
        h('button', { class: 'btn', type: 'button', 'aria-label': 'Remove this approver', onclick: () => { row.remove(); number(); } }, 'Remove'));
      return row;
    }
    function number() {
      const rows = [...apRows.querySelectorAll('.ap-row')];
      rows.forEach((r, i) => { r.querySelector('.ap-num').textContent = (i + 1) + '.' + (i === rows.length - 1 ? ' Final say' : ''); });
    }
    ((s.approvals && s.approvals.approvers) || []).forEach(a => apRows.append(apRow(a)));
    number();
    const addAp = h('button', { class: 'btn', type: 'button', id: 's-add-approver', onclick: () => { apRows.append(apRow()); number(); apRows.lastChild.querySelector('.ap-title').focus(); } }, '+ Add approver');
    const types = Object.keys(TYPE_LABEL).map(t => h('input', { type: 'checkbox', value: t, checked: s.vendorTypes.includes(t) }));
    const cEmail = h('input', { type: 'email', id: 's-contact-email', value: s.company.contactEmail || '' });
    const cPhone = h('input', { type: 'tel', id: 's-contact-phone', value: s.company.contactPhone || '' });
    const p = me();
    const myName = h('input', { type: 'text', id: 's-me-name', value: p.name });
    const myTitle = h('input', { type: 'text', id: 's-me-title', value: p.title });
    const myRole = h('select', { id: 's-me-role' }, h('option', { value: 'reviewer' }, 'Reviewer'), h('option', { value: 'approver' }, 'Approver'));
    myRole.value = p.role;
    const err = h('div');
    render(flash(), h('div', { class: 'card', style: 'max-width:720px' },
      h('h1', {}, 'Settings'),
      h('p', { class: 'small mute' }, 'Saved in settings.json in the records folder, shared by everyone who opens it.'),
      err,
      h('h3', {}, 'You, on this computer'),
      h('p', { class: 'small mute' }, 'vi.me' in unsaved
        ? 'This browser is not saving data for this page, so your name is kept only until you close or reload this tab. It goes on every record you make.'
        : 'Saved in this browser only. Your name goes on every record you make.'),
      h('div', { class: 'grid2' },
        h('div', { class: 'field' }, h('label', { for: 's-me-name' }, 'Your name'), myName),
        h('div', { class: 'field' }, h('label', { for: 's-me-title' }, 'Your title'), myTitle),
        h('div', { class: 'field' }, h('label', { for: 's-me-role' }, 'Your role'), myRole)),
      h('h3', {}, 'Shown on vendor forms'),
      h('div', { class: 'grid2' },
        h('div', { class: 'field' }, h('label', { for: 's-contact-email' }, 'Email vendors send their file to'), cEmail),
        h('div', { class: 'field' }, h('label', { for: 's-contact-phone' }, 'Phone vendors call for the passphrase'), cPhone)),
      h('span', { class: 'lbl' }, 'Vendor types'),
      types.map(cb => h('label', { class: 'check' }, cb, TYPE_LABEL[cb.value])),
      h('label', { class: 'check' }, fmcsa, 'FMCSA lookups (not built yet; saves your choice)'),
      h('label', { class: 'check' }, track, 'Track all policies for renewals (not built yet; saves your choice)'),
      h('h3', {}, 'Kind of work'),
      setupLine(),
      h('h3', {}, 'Additional approvers'),
      h('p', { class: 'small mute' }, 'Who exceptions and business decisions go to after the reviewer signs, in order. The last one has the final say. Leave it empty and one approver signs alone. Set this to fit your company. The app\'s checks are recommendations, not rules you have to follow.'),
      apRows, addAp,
      h('button', { class: 'btn pri', id: 'save-settings', onclick: async () => {
        const vt = types.filter(c => c.checked).map(c => c.value);
        if (!vt.length) return err.replaceChildren(h('div', { class: 'banner bad' }, 'Keep at least one vendor type.'));
        if (cEmail.value.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cEmail.value.trim())) return err.replaceChildren(h('div', { class: 'banner bad' }, 'That email address does not look right.'));
        const approvers = [...apRows.querySelectorAll('.ap-row')].map(r => ({ title: r.querySelector('.ap-title').value.trim(), name: r.querySelector('.ap-name').value.trim() }))
          .filter(a => a.title || a.name).map(a => a.name ? a : { title: a.title });
        if (approvers.some(a => !a.title)) return err.replaceChildren(h('div', { class: 'banner bad' }, 'Give each additional approver a title.'));
        if (myName.value.trim() || myTitle.value.trim()) setMe({ name: myName.value.trim(), title: myTitle.value.trim(), role: myRole.value });
        const company = Object.assign({}, s.company);
        if (cEmail.value.trim()) company.contactEmail = cEmail.value.trim(); else delete company.contactEmail;
        if (cPhone.value.trim()) company.contactPhone = cPhone.value.trim(); else delete company.contactPhone;
        state.settings = await S.writeSettings(state.root, Object.assign({}, s, {
          company, vendorTypes: vt, fmcsaLookups: fmcsa.checked, trackAllPolicies: track.checked,
          approvals: Object.assign({ exceptionApprovers: 1, tier3SecondSignoff: false }, s.approvals, { approvers: approvers }) }));
        state.msg = ['ok', 'Settings saved.'];
        settingsScreen();
      } }, 'Save settings')));
  }

  /* Ask before leaving with unsaved edits, or with an in-memory demo that leaving would wipe. */
  window.addEventListener('beforeunload', e => { if (dirty() || (state.mode === 'demo' && state.memoryDemo && state.settings)) { e.preventDefault(); e.returnValue = ''; } });

  const screens = window.VIScreens({ state, h, chip, render, me, setMe, fmtDate, show, flash, TYPE_LABEL });
  const help = window.VIHelp({ state, h, render, show });

  /* ?demo opens the demo directly (used by tests). */
  if (new URLSearchParams(location.search).has('demo')) startDemo(); else startScreen();
})();
