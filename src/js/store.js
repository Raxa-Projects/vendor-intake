/* Vendor Intake store: reads and writes the records folder.
   Works with any File System Access directory handle: a folder the user picked
   (showDirectoryPicker), the browser's private storage in demo mode
   (navigator.storage.getDirectory), or the in-memory folder in memfolder.js when
   the browser gives the page no private storage. JSON files are the source of truth. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.VIStore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const VV = (typeof module === 'object' && module.exports) ? require('./vendor.js') : self.VIVendor;
  const VZ = (typeof module === 'object' && module.exports) ? require('./zip.js') : self.VIZip;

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

  /* ---------- files as bytes ---------- */
  async function writeBytes(d, name, data) {
    const fh = await d.getFileHandle(name, { create: true });
    const w = await fh.createWritable();
    await w.write(data);
    await w.close();
  }
  async function readBytes(d, name) {
    const file = await (await d.getFileHandle(name)).getFile();
    if (file.arrayBuffer) return new Uint8Array(await file.arrayBuffer());
    return new TextEncoder().encode(await file.text());
  }
  /* A name that is free in this folder: "name.json", then "name 2.json" and so on. Nothing is overwritten. */
  async function freeName(d, name) {
    if (!(await exists(d, name))) return name;
    const dot = name.lastIndexOf('.');
    const base = dot > 0 ? name.slice(0, dot) : name, ext = dot > 0 ? name.slice(dot) : '';
    for (let i = 2; i < 1000; i++) { const n = base + ' ' + i + ext; if (!(await exists(d, n))) return n; }
    throw new Error('Too many files named ' + name);
  }
  async function listNames(d) {
    const out = [];
    for await (const [name, handle] of d.entries()) out.push({ name, kind: handle.kind, handle });
    return out.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  }

  /* ---------- vendor folders ---------- */
  const V_SUB = ['log', 'submissions', 'documents'];

  /* Every vendor folder in the four status folders, plus anything odd the reviewer should see. */
  async function listVendors(root) {
    const vendors = [], conflicts = [], strays = [];
    for (const folder of STATUS_FOLDERS) {
      const d = await root.getDirectoryHandle(folder, { create: true });
      for (const e of await listNames(d)) {
        if (VV.isConflictCopy(e.name)) { conflicts.push(folder + '/' + e.name); continue; }
        if (e.kind !== 'directory') { strays.push(folder + '/' + e.name); continue; }
        const id = VV.parseId(e.name);
        if (id == null) { strays.push(folder + '/' + e.name); continue; }
        vendors.push({ id: VV.formatId(id), folder, dirName: e.name, handle: e.handle });
      }
    }
    const byId = new Map();
    for (const v of vendors) byId.set(v.id, (byId.get(v.id) || []).concat(v));
    const duplicates = [...byId.values()].filter(list => list.length > 1);
    return { vendors, conflicts, strays, duplicates };
  }

  async function readEvents(vdir) {
    const log = await vdir.getDirectoryHandle('log', { create: true });
    const events = [], conflicts = [];
    for (const e of await listNames(log)) {
      if (e.kind !== 'file' || !/\.json$/.test(e.name)) continue;
      if (VV.isConflictCopy(e.name)) conflicts.push(e.name);
      try { events.push(await readJson(log, e.name)); } catch (err) { conflicts.push(e.name + ' (could not be read)'); }
    }
    return { events, conflicts };
  }

  /* Every change is a new dated file with the person's name. */
  async function writeEvent(vdir, event) {
    if (!event.at || !event.type || !event.vendorId) throw new Error('An event needs at, type and vendorId.');
    const log = await vdir.getDirectoryHandle('log', { create: true });
    const who = event.by && event.by.name ? ' ' + VV.safeName(event.by.name, 40) : '';
    const name = await freeName(log, VV.stamp(event.at) + ' ' + event.type + who + '.json');
    await writeJson(log, name, Object.assign({ schemaVersion: '1.0', kind: 'vendor-intake/event' }, event));
    return name;
  }

  /* vendor.json is a summary, rebuilt from the log every time. */
  async function rebuildSummary(vdir) {
    const { events, conflicts } = await readEvents(vdir);
    const summary = VV.summarize(events);
    await writeJson(vdir, 'vendor.json', summary);
    return { summary, conflicts };
  }

  async function createVendor(root, inviteEvent) {
    const dirName = VV.vendorFolderName(inviteEvent.vendorId, inviteEvent.vendorName);
    const all = await listVendors(root);
    if (all.vendors.some(v => v.id === inviteEvent.vendorId)) throw conflict(inviteEvent.vendorId + ' is already used. Try again.');
    const parent = await root.getDirectoryHandle(VV.folderFor('invited'), { create: true });
    const vdir = await parent.getDirectoryHandle(dirName, { create: true });
    for (const s of V_SUB) await vdir.getDirectoryHandle(s, { create: true });
    await writeEvent(vdir, inviteEvent);
    await rebuildSummary(vdir);
    return { folder: VV.folderFor('invited'), dirName, handle: vdir };
  }

  async function hashTree(d, prefix, out) {
    for (const e of await listNames(d)) {
      const path = prefix + e.name;
      if (e.kind === 'directory') await hashTree(e.handle, path + '/', out);
      else out.set(path, await VZ.sha256Hex(await readBytes(d, e.name)));
    }
    return out;
  }
  async function copyTree(from, to) {
    for (const e of await listNames(from)) {
      if (e.kind === 'directory') await copyTree(e.handle, await to.getDirectoryHandle(e.name, { create: true }));
      else await writeBytes(to, e.name, await readBytes(from, e.name));
    }
  }

  /* Copy, check every file hash, then remove the original (brief 9b).
     If any hash differs, the copy is removed and the original stays. */
  async function moveVendor(root, v, toFolder) {
    if (v.folder === toFolder) return v;
    const src = await root.getDirectoryHandle(v.folder);
    const dst = await root.getDirectoryHandle(toFolder, { create: true });
    if ((await listNames(dst)).some(e => e.name === v.dirName)) throw conflict('A folder named ' + v.dirName + ' is already in ' + toFolder + '. Nothing was moved.');
    const before = await hashTree(v.handle, '', new Map());
    const copy = await dst.getDirectoryHandle(v.dirName, { create: true });
    await copyTree(v.handle, copy);
    const after = await hashTree(copy, '', new Map());
    const same = before.size === after.size && [...before].every(([k, h]) => after.get(k) === h);
    if (!same) {
      await dst.removeEntry(v.dirName, { recursive: true });
      const e = new Error('The copy in ' + toFolder + ' did not match the original, so nothing was moved. If the folder is on OneDrive or Google Drive, make sure every file is downloaded, then try again.');
      e.code = 'hash-mismatch';
      throw e;
    }
    await src.removeEntry(v.dirName, { recursive: true });
    return { id: v.id, folder: toFolder, dirName: v.dirName, handle: copy };
  }

  /* Duplicates are never deleted: the copy you don't keep goes to _set aside. */
  async function setAside(root, v) {
    const aside = await root.getDirectoryHandle('_set aside', { create: true });
    const name = await freeName(aside, v.dirName + ' from ' + v.folder);
    const copy = await aside.getDirectoryHandle(name, { create: true });
    await copyTree(v.handle, copy);
    const before = await hashTree(v.handle, '', new Map()), after = await hashTree(copy, '', new Map());
    if (before.size !== after.size || ![...before].every(([k, h]) => after.get(k) === h)) throw new Error('Could not set that copy aside safely. Nothing was changed.');
    await (await root.getDirectoryHandle(v.folder)).removeEntry(v.dirName, { recursive: true });
    return name;
  }

  /* ---------- locks: who is reviewing what ---------- */
  async function readLock(root, id) {
    const d = await root.getDirectoryHandle('_locks', { create: true });
    try { return await readJson(d, id + '.json'); } catch (e) { return null; }
  }
  async function writeLock(root, id, person) {
    const d = await root.getDirectoryHandle('_locks', { create: true });
    const lock = { vendorId: id, name: person.name, device: person.device || '', at: new Date().toISOString() };
    await writeJson(d, id + '.json', lock);
    return lock;
  }
  async function clearLock(root, id, person) {
    const d = await root.getDirectoryHandle('_locks', { create: true });
    const lock = await readLock(root, id);
    if (lock && person && !VV.samePerson(lock.name, person.name)) return false;
    if (lock) await d.removeEntry(id + '.json');
    return true;
  }

  /* ---------- agreements: the company's own documents, versioned ---------- */
  const AG_DIR = ['agreements'];
  async function listAgreementVersions(root) {
    const d = await dir(root, AG_DIR, true);
    const out = [];
    for await (const [name, handle] of d.entries()) {
      const m = /^index-v(\d{4,})\.json$/.exec(name);
      if (m && handle.kind === 'file') out.push(Number(m[1]));
    }
    return out.sort((a, b) => a - b);
  }
  async function loadAgreements(root) {
    const versions = await listAgreementVersions(root);
    if (!versions.length) return { version: 0, agreements: [] };
    return readJson(await dir(root, AG_DIR), 'index-' + versionFile(versions[versions.length - 1]));
  }
  /* Adds or replaces one document. The old file and the old index stay. */
  async function saveAgreement(root, current, item, data, who) {
    const d = await dir(root, AG_DIR, true);
    const sha256 = await VZ.sha256Hex(data);
    const prev = current.agreements.find(a => a.id === item.id);
    const version = prev ? prev.version + 1 : 1;
    const ext = item.kind === 'pdf' ? '.pdf' : '.txt';
    const file = await freeName(d, VV.safeName(item.name, 60) + ' v' + version + ext);
    await writeBytes(d, file, data);
    const at = new Date().toISOString();
    const entry = { id: item.id, name: item.name, kind: item.kind, version, sha256, file, size: data.length, savedAt: at, savedBy: who };
    const doc = { schemaVersion: '1.0', kind: 'vendor-intake/agreements', version: current.version + 1, savedAt: at, savedBy: who,
      agreements: current.agreements.filter(a => a.id !== item.id).concat(entry) };
    const name = 'index-v' + String(doc.version).padStart(4, '0') + '.json';
    if (await exists(d, name)) throw conflict('Someone saved agreements at the same time. Reload and try again.');
    await writeJson(d, name, doc);
    return doc;
  }
  /* Every version of every agreement this company ever saved: "id@version" -> SHA-256. */
  async function agreementHistory(root) {
    const d = await dir(root, AG_DIR, true);
    const out = new Map();
    for (const v of await listAgreementVersions(root)) {
      const doc = await readJson(d, 'index-' + versionFile(v));
      for (const a of doc.agreements || []) out.set(a.id + '@' + a.version, a.sha256);
    }
    return out;
  }
  async function readAgreementFile(root, entry) { return readBytes(await dir(root, AG_DIR), entry.file); }

  async function writeTop(root, folder, name, data) {
    const d = folder ? await root.getDirectoryHandle(folder, { create: true }) : root;
    await writeBytes(d, name, data);
    return name;
  }

  return {
    STATUS_FOLDERS, TOP_FOLDERS, versionFile, isRecordsFolder, initFolder, readSettings, writeSettings,
    listVersions, loadCurrentRequirements, loadRequirementsVersion, saveRequirementsVersion, readJson, writeJson,
    writeBytes, readBytes, freeName, listNames, listVendors, readEvents, writeEvent, rebuildSummary, createVendor,
    moveVendor, setAside, hashTree, readLock, writeLock, clearLock, listAgreementVersions, loadAgreements, saveAgreement,
    readAgreementFile, agreementHistory, writeTop
  };
});
