/* Vendor Intake reviewer help center.
   Topics on the left, one topic at a time on the right, and a search box that filters both.
   Insurance terms and the sample certificate come from coi.js, the same text vendors see.
   General information, not legal or insurance advice. */
window.VIHelp = function (api) {
  'use strict';
  const { state, h, render, show } = api;
  const C = window.VICoi;
  if (!document.getElementById('coi-style')) {
    const st = document.createElement('style'); st.id = 'coi-style'; st.textContent = C.CSS; document.head.append(st);
  }

  const p = (...t) => h('p', {}, ...t);
  const TOPICS = [
    { id: 'start', title: 'Getting started', body: () => [
      h('div', { class: 'banner info' }, 'Vendor Intake walks you through a typical vendor review. Set it up to fit your business. Every business has its own risk appetite, so the final call is always yours.'),
      p('Vendor Intake runs on this computer. Nothing goes online. Your records live in one folder you pick, often a shared drive your team already backs up.'),
      p('The usual order: set your company name, contact email and phone in Settings. Decide the insurance requirements for each vendor type. Add your agreements. Then invite vendors.'),
      p('Each vendor fills in a form on any device and sends back one locked file. You import it, review it and move the vendor to Complete.')] },
    { id: 'folder', title: 'The records folder', body: () => [
      p('The folder has four status folders: 1 New, 2 In Progress, 3 Failed and 4 Complete. Each vendor has one folder that moves between them as its status changes.'),
      p('Inside a vendor folder, log/ holds dated events that are never changed. vendor.json is rebuilt from the log, so a hand edit there is overwritten.'),
      p('If someone moves a vendor folder by hand, the Vendors screen points it out and offers to put it back.')] },
    { id: 'invite', title: 'Inviting a vendor', body: () => [
      p('Invite makes a vendor form for one vendor. Post it on your website or send a share link. The form says who to call for the passphrase that locks the finished file.'),
      p('Pick the insurance requirements that fit the work. The form shows the vendor plain-English notes and a sample certificate built from those requirements.'),
      p('A form more than 30 days old is flagged on the Vendors screen. Make a new form if the vendor lost it or your requirements changed.')] },
    { id: 'tiers', title: 'Which tier?', body: tiersTopic },
    { id: 'terms', title: 'Insurance terms', body: termsTable },
    { id: 'sample', title: 'Sample certificate', body: sampleTopic },
    { id: 'sources', title: 'Sources', body: sourcesTopic },
    { id: 'limits', title: 'Target and minimum limits', body: () => [
      p('Each limit on the Insurance requirements screen has a target and a minimum. The target is what you ask for. The minimum is the lowest you accept.'),
      p('Between the two is a business decision someone signs off on. Under the minimum is a fail. The sample certificate always shows the target.'),
      p('An umbrella counts toward a line only if your requirements say it does, and only on per-occurrence limits.')] },
    { id: 'bank', title: 'Bank changes and callbacks', body: () => [
      p('When a vendor sends new payment details, the vendor is flagged. Call the vendor on a number you already had on file, never one from the new submission or an email.'),
      p('Log the call. A second, different person approves the change before anyone pays the new account.')] },
    { id: 'agreements', title: 'Agreements', body: () => [
      p('Agreements are the documents a vendor reads and agrees to in the form. Each change makes a new version; old versions are kept.'),
      p('When an agreement changes, vendors who agreed to an older version are flagged so you can ask them to agree again.')] }
  ];

  function tiersTopic() {
    const sample = (state.sampleReq && state.sampleReq.groups) || [];
    const groups = (((state.req && state.req.groups) || []).length ? state.req.groups : sample).filter(g => g.tier);
    const rows = groups.map(g => Object.assign({ g }, C.whoFits(g, sample) || {}));
    return [
      p('Service providers come in three tiers. Each tier asks for different limits, so the tier decides what certificate the vendor needs.'),
      h('table', { id: 'tiers-table' },
        h('thead', {}, h('tr', {}, ['Tier', 'Who fits', 'Examples'].map(t => h('th', { scope: 'col' }, t)))),
        h('tbody', {}, matches(rows, r => [r.g.label, r.summary, (r.examples || []).join(' ')].join(' ')).map(r =>
          h('tr', {}, h('th', { scope: 'row' }, r.g.label), h('td', {}, r.summary || ''), h('td', {}, (r.examples || []).join(', ')))))),
      h('ul', {}, C.TIER_RULES.map(t => h('li', {}, t))),
      h('div', { class: 'banner info' }, 'Sample wording until you change it. Edit it in your insurance requirements file to fit your operations. General information, not legal or insurance advice.')];
  }

  /* Every source behind the samples, in one place. Links open the owner's own page. */
  function sourcesTopic() {
    const doc = state.req && state.req.sources ? state.req : state.sampleReq || {};
    /* Kept per vendor type and tier: a source can back a coverage in one group and not in another. */
    const usedFor = code => (doc.groups || []).map(g => ({ group: g.label, items: [...(g.lines || []), ...(g.conditions || [])]
      .filter(x => (x.sources || []).some(s => s.code === code)).map(x => x.label).join(', ') })).filter(u => u.items);
    const rows = Object.entries(doc.sources || {}).map(([code, s]) => ({ code, s, used: usedFor(code) }));
    /* A search that fits the page but no single row, like "sources", keeps every row. */
    const found = matches(rows, r => [r.code, r.s.title, ...r.used.map(u => u.group + ' ' + u.items)].join(' '));
    return [
      p('The sample limits were checked against these public pages. Each link opens the owner\'s own page.'),
      h('div', { class: 'banner info', id: 'no-endorsement' }, "These organizations don't endorse or sponsor Vendor Intake."),
      h('table', { id: 'sources-table' },
        h('thead', {}, h('tr', {}, ['Short name', 'Source', 'Used for', 'Checked'].map(t => h('th', { scope: 'col' }, t)))),
        h('tbody', {}, (found.length ? found : rows).map(r =>
          h('tr', {}, h('th', { scope: 'row' }, r.code),
            h('td', {}, h('a', { href: r.s.url, target: '_blank', rel: 'noopener noreferrer' }, r.s.title)),
            h('td', {}, r.used.length ? r.used.map(u => h('div', {}, h('b', {}, u.group + ': '), u.items)) : 'Background'), h('td', {}, r.s.checkedOn || ''))))),
      p('Anything marked RaxaRisk opinion has no government or university source behind it. It is one risk manager\'s view, not a fact or a standard. Set your own number.'),
      p('Sources change. Check the current page, and confirm your limits with your insurance broker and attorney.')];
  }

  function termsTable() {
    return [
      h('div', { class: 'banner info' }, 'General information on common practice, not legal or insurance advice. Your broker and attorney decide what fits your contracts. Vendors see a shorter, plain version of these notes in their form.'),
      h('table', { id: 'terms-table' },
        h('thead', {}, h('tr', {}, ['Term', 'What it is', "What's commonly asked", 'Watch for'].map(t => h('th', { scope: 'col' }, t)))),
        h('tbody', {}, matches(C.TERMS, t => [t.term, t.what, t.asked, t.watch].join(' ')).map(t =>
          h('tr', {}, h('th', { scope: 'row' }, t.term), h('td', {}, t.what), h('td', {}, t.asked), h('td', {}, t.watch)))))];
  }

  /* Only a group that asks for insurance has a sample certificate. */
  function sampleGroups() { return ((state.req && state.req.groups) || []).filter(C.asks); }
  function sampleTopic() {
    const groups = sampleGroups();
    const intro = p('Built from the requirements you accepted: your company as additional insured, your limits and the endorsements to attach. Vendors see it in their form and can download it for their agent. It is an original layout, not an ACORD form, filled with made-up vendor data. It only shows what you ask for; it never reads or checks a real certificate.');
    if (!groups.length) return [intro, h('div', { class: 'banner warn' }, 'No requirements group asks for insurance. On the Insurance requirements screen, accept a group, or set at least one coverage to Always or If applicable. The sample is built from it.')];
    const pick = h('select', { id: 'sample-group' }, groups.map(g => h('option', { value: g.id }, g.label)));
    if (state.helpGroup && groups.some(g => g.id === state.helpGroup)) pick.value = state.helpGroup;
    const box = h('div', { id: 'sample-preview' });
    const company = { name: (state.settings && state.settings.company && state.settings.company.name) || 'Your company' };
    const spec = () => C.sampleSpec(groups.find(g => g.id === pick.value), company, { vendorName: 'Sample Vendor LLC' });
    const draw = () => { state.helpGroup = pick.value; box.innerHTML = C.bodyHtml(spec()); };   // values are escaped in bodyHtml
    pick.addEventListener('change', draw);
    draw();
    return [intro,
      h('div', { class: 'row', style: 'margin-bottom:10px' },
        h('label', { for: 'sample-group', class: 'lbl', style: 'margin:0' }, 'Preview what vendors see for'), pick,
        h('button', { class: 'btn', id: 'sample-download', onclick: () => {
          const url = URL.createObjectURL(new Blob([C.sampleHtml(spec())], { type: 'text/html' }));
          const a = h('a', { href: url, download: 'Sample certificate ' + pick.value + '.html', style: 'display:none' });
          document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000);
        } }, 'Download sample'),
        h('button', { class: 'linkish', onclick: () => show('requirements') }, 'Change the requirements')),
      h('div', { style: 'max-width:760px' }, box),
      h('p', { class: 'small mute', style: 'margin-top:10px' }, 'Where this comes from: the public sources on the Sources page in Help, plus samples marked RaxaRisk opinion.')];
  }

  /* ---------- search ---------- */
  function words() { return String(state.helpQuery || '').toLowerCase().split(/\s+/).filter(Boolean); }
  function matches(items, text) {
    const w = words();
    return w.length ? items.filter(i => { const t = text(i).toLowerCase(); return w.every(x => t.includes(x)); }) : items;
  }
  function topicText(t) {
    if (t.id === 'terms') return t.title + ' ' + C.TERMS.map(x => [x.term, x.what, x.asked, x.watch].join(' ')).join(' ');
    if (t.id === 'tiers') { const g = (state.sampleReq && state.sampleReq.groups) || []; return t.title + ' tier hazard ' + g.map(x => [x.label, (x.whoFits || {}).summary, ((x.whoFits || {}).examples || []).join(' ')].join(' ')).join(' ') + ' ' + C.TIER_RULES.join(' '); }
    if (t.id === 'sample') return t.title + ' certificate additional insured endorsement acord sample';
    const div = document.createElement('div'); div.append(...t.body()); return t.title + ' ' + div.textContent;
  }

  function screen() {
    const found = matches(TOPICS, topicText);
    if (!found.some(t => t.id === state.helpTopic)) state.helpTopic = (found[0] || TOPICS[0]).id;
    const topic = TOPICS.find(t => t.id === state.helpTopic);
    const search = h('input', { type: 'search', id: 'help-search', placeholder: 'Search help', 'aria-label': 'Search help', value: state.helpQuery || '' });
    search.value = state.helpQuery || '';
    search.addEventListener('input', () => { state.helpQuery = search.value; screen(); const s = document.getElementById('help-search'); s.focus(); s.setSelectionRange(s.value.length, s.value.length); });
    render(h('div', { class: 'help' },
      h('nav', { class: 'card help-nav', 'aria-label': 'Help topics' },
        search,
        h('h2', { style: 'margin:12px 0 6px' }, 'Topics'),
        found.length ? h('ul', {}, found.map(t => h('li', {}, h('button', { class: 'linkish' + (t.id === topic.id ? ' on' : ''), 'aria-current': t.id === topic.id ? 'page' : null,
          onclick: () => { state.helpTopic = t.id; screen(); document.getElementById('help-topic').focus(); } }, t.title))))
          : h('p', { class: 'mute', id: 'help-none' }, 'Nothing matches. Try another word.')),
      h('section', { class: 'card help-main', 'aria-labelledby': 'help-topic' },
        h('h1', { id: 'help-topic', tabindex: '-1' }, topic.title), topic.body())));
  }

  return { screen };
};
