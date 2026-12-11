/* Vendor Intake store: reads and writes the records folder.
   Works with any File System Access directory handle: a folder the user picked
   (showDirectoryPicker) or the browser's private storage in demo mode
   (navigator.storage.getDirectory). JSON files are the source of truth. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.VIStore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const STATUS_FOLDERS = ['1 New', '2 In Progress', '3 Failed', '4 Complete'];
  const TOP_FOLDERS = ['rules', 'agreements', 'invites', '_locks'].concat(STATUS_FOLDERS);
  const REQ_DIR = ['rules', 'insurance-requirements'];

  function conflict(message) {
    const e = new Error(message); e.code = 'conflict'; return e;
  }

  async function dir(root, parts, create) {
    let d = root;
    for (const p of parts) d = await d.getDirectoryHandle(p, { create: !!create });
    return d;
  }

  async function exists(d, name) {
    try { await d.getFileHandle(name); return true; }
    catch (e) { if (e && (e.name === 'NotFoundError' || e.code === 'ENOENT')) return false; throw e; }
  }

  async function readJson(d, name) {
    const fh = await d.getFileHandle(name);
    const file = await fh.getFile();
    return JSON.parse(await file.text());
  }

  async function writeJson(d, name, data) {
    const fh = await d.getFileHandle(name, { create: true });
    const w = await fh.createWritable();
    await w.write(JSON.stringify(data, null, 2) + '\n');
    await w.close();
  }

  async function isRecordsFolder(root) {
    return exists(root, 'settings.json');
  }

  /* Creates the folder tree. Never replaces an existing settings.json. */
  async function initFolder(root, settings) {
    for (const name of TOP_FOLDERS) await root.getDirectoryHandle(name, { create: true });
    await dir(root, REQ_DIR, true);
    if (await exists(root, 'settings.json')) return { created: false, settings: await readJson(root, 'settings.json') };
    await writeJson(root, 'settings.json', settings);
    return { created: true, settings };
  }

  async function readSettings(root) { return readJson(root, 'settings.json'); }

  async function writeSettings(root, settings) {
    const s = Object.assign({}, settings, { updatedAt: new Date().toISOString() });
    await writeJson(root, 'settings.json', s);
    return s;
  }

  function versionFile(n) { return 'v' + String(n).padStart(4, '0') + '.json'; }

  async function listVersions(root) {
    const d = await dir(root, REQ_DIR, true);
    const out = [];
    for await (const [name, handle] of d.entries()) {
      const m = /^v(\d{4,})\.json$/.exec(name);
      if (m && handle.kind === 'file') out.push(Number(m[1]));
    }
    return out.sort((a, b) => a - b);
  }

  /* Highest saved version, or the shipped sample when none is saved yet. */
  async function loadCurrentRequirements(root, sample) {
    const versions = await listVersions(root);
    if (!versions.length) return JSON.parse(JSON.stringify(sample));
    const d = await dir(root, REQ_DIR);
    return readJson(d, versionFile(versions[versions.length - 1]));
  }

  async function loadRequirementsVersion(root, n) {
    return readJson(await dir(root, REQ_DIR), versionFile(n));
  }

  /* Append-only. If someone else already saved this number, nothing is written. */
  async function saveRequirementsVersion(root, doc) {
    if (!Number.isInteger(doc.version) || doc.version < 1) throw new Error('Version must be 1 or higher.');
    const d = await dir(root, REQ_DIR, true);
    const name = versionFile(doc.version);
    if (await exists(d, name)) throw conflict('Someone saved version ' + doc.version + ' first. Reload and try again.');
    const versions = await listVersions(root);
    const latest = versions.length ? versions[versions.length - 1] : 0;
    if (doc.version !== latest + 1) throw conflict('Requirements changed since you opened them. Reload and try again.');
    await writeJson(d, name, doc);
    return name;
  }

  return {
    STATUS_FOLDERS, TOP_FOLDERS, versionFile, isRecordsFolder, initFolder, readSettings, writeSettings,
    listVersions, loadCurrentRequirements, loadRequirementsVersion, saveRequirementsVersion, readJson, writeJson
  };
});
