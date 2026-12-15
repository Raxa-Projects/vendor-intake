import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { memDir, tree } from './memdir.mjs';
const require = createRequire(import.meta.url);
const S = require('../../src/js/store.js');

const who = { name: 'Dana Ortiz', title: 'Office Manager' };
const settings = { schemaVersion: '1.0', kind: 'vendor-intake/settings', createdAt: '2026-12-15T10:00:00Z',
  company: { name: 'Sample Facilities Co' }, vendorTypes: ['service-provider'], fmcsaLookups: false, trackAllPolicies: false,
  approvals: { exceptionApprovers: 1, tier3SecondSignoff: false } };
const invite = (id, name, at) => ({ type: 'invited', at: at || '2026-12-15T10:00:00.000Z', vendorId: id, vendorName: name, vendorType: 'service-provider', by: who, formId: id + '-x', passphrase: 'ABCD-EFGH-JKLM' });

async function ready() { const root = memDir(); await S.initFolder(root, settings); return root; }

test('a new vendor gets a folder in 1 New with a log and vendor.json', async () => {
  const root = await ready();
  const v = await S.createVendor(root, invite('V-0001', 'Sample HVAC Co.'));
  assert.equal(v.folder, '1 New');
  assert.equal(v.dirName, 'V-0001 Sample HVAC Co');
  const files = await tree(root.kids.get('1 New'));
  assert.ok(files.includes('V-0001 Sample HVAC Co/vendor.json'));
  assert.ok(files.some(f => /^V-0001 Sample HVAC Co\/log\/2026-12-15T10-00-00Z invited Dana Ortiz\.json$/.test(f)), files.join(', '));
  await assert.rejects(S.createVendor(root, invite('V-0001', 'Other')), e => e.code === 'conflict');
});

test('events never overwrite each other', async () => {
  const root = await ready();
  const v = await S.createVendor(root, invite('V-0001', 'Sample HVAC Co'));
  const e = { type: 'review-started', at: '2026-12-15T11:00:00.000Z', vendorId: 'V-0001', by: who };
  const a = await S.writeEvent(v.handle, e), b = await S.writeEvent(v.handle, e);
  assert.notEqual(a, b);
  assert.equal((await S.readEvents(v.handle)).events.length, 3);
  const { summary } = await S.rebuildSummary(v.handle);
  assert.equal(summary.status, 'in-review');
});

test('moving a vendor copies, checks every hash, then removes the original', async () => {
  const root = await ready();
  const v = await S.createVendor(root, invite('V-0001', 'Sample HVAC Co'));
  await S.writeBytes(await v.handle.getDirectoryHandle('documents'), 'w9.pdf', new Uint8Array([37, 80, 68, 70, 1, 2, 3]));
  const before = await tree(v.handle);
  const moved = await S.moveVendor(root, { id: 'V-0001', folder: '1 New', dirName: v.dirName, handle: v.handle }, '2 In Progress');
  assert.equal(moved.folder, '2 In Progress');
  assert.equal(root.kids.get('1 New').kids.size, 0);
  assert.deepEqual(await tree(moved.handle), before);
});

test('a file that reads differently during the move (sync placeholder) stops the move and keeps the original', async () => {
  const root = await ready();
  const v = await S.createVendor(root, invite('V-0001', 'Sample HVAC Co'));
  const docs = await v.handle.getDirectoryHandle('documents');
  await S.writeBytes(docs, 'coi.pdf', new Uint8Array([1, 2, 3]));
  const fh = docs.kids.get('coi.pdf');
  let reads = 0;
  const real = fh.getFile.bind(fh);
  fh.getFile = async () => { reads++; const f = await real(); if (reads === 2) return { ...f, arrayBuffer: async () => new Uint8Array([9]).buffer }; return f; };
  await assert.rejects(S.moveVendor(root, { id: 'V-0001', folder: '1 New', dirName: v.dirName, handle: v.handle }, '2 In Progress'), e => e.code === 'hash-mismatch');
  assert.ok(root.kids.get('1 New').kids.has(v.dirName), 'original stays');
  assert.equal(root.kids.get('2 In Progress').kids.size, 0, 'copy removed');
});

test('a move never lands on an existing folder', async () => {
  const root = await ready();
  const v = await S.createVendor(root, invite('V-0001', 'Sample HVAC Co'));
  await root.kids.get('2 In Progress').getDirectoryHandle(v.dirName, { create: true });
  await assert.rejects(S.moveVendor(root, { id: 'V-0001', folder: '1 New', dirName: v.dirName, handle: v.handle }, '2 In Progress'), e => e.code === 'conflict');
});

test('listing finds vendors, sync conflict copies, duplicates and strays', async () => {
  const root = await ready();
  await S.createVendor(root, invite('V-0001', 'Sample HVAC Co'));
  const dup = await root.kids.get('4 Complete').getDirectoryHandle('V-0001 Sample HVAC Co', { create: true });
  await S.writeEvent(dup, invite('V-0001', 'Sample HVAC Co'));
  await root.kids.get('2 In Progress').getDirectoryHandle('V-0002 Sample (conflicted copy 2026-12-14)', { create: true });
  await root.kids.get('3 Failed').getDirectoryHandle('Old stuff', { create: true });
  const L = await S.listVendors(root);
  assert.deepEqual(L.vendors.map(v => v.id), ['V-0001', 'V-0001']);
  assert.equal(L.duplicates.length, 1);
  assert.deepEqual(L.conflicts, ['2 In Progress/V-0002 Sample (conflicted copy 2026-12-14)']);
  assert.deepEqual(L.strays, ['3 Failed/Old stuff']);
  const kept = L.duplicates[0][0], other = L.duplicates[0][1];
  await S.setAside(root, other);
  assert.equal((await S.listVendors(root)).duplicates.length, 0);
  assert.ok([...root.kids.get('_set aside').kids.keys()][0].startsWith('V-0001 Sample HVAC Co from'));
  void kept;
});

test('locks: write, read, and only the holder clears their own', async () => {
  const root = await ready();
  await S.writeLock(root, 'V-0001', { name: 'Dana Ortiz', device: 'd1' });
  assert.equal((await S.readLock(root, 'V-0001')).name, 'Dana Ortiz');
  assert.equal(await S.clearLock(root, 'V-0001', { name: 'Sam Reyes' }), false);
  assert.equal(await S.clearLock(root, 'V-0001', { name: 'dana ortiz' }), true);
  assert.equal(await S.readLock(root, 'V-0001'), null);
});

test('agreements are versioned: a new version adds files and an index, nothing is overwritten', async () => {
  const root = await ready();
  let doc = await S.loadAgreements(root);
  assert.deepEqual(doc, { version: 0, agreements: [] });
  doc = await S.saveAgreement(root, doc, { id: 'terms', name: 'Terms', kind: 'text' }, new TextEncoder().encode('v1 text'), who);
  doc = await S.saveAgreement(root, doc, { id: 'site', name: 'Site rules', kind: 'text' }, new TextEncoder().encode('site'), who);
  doc = await S.saveAgreement(root, doc, { id: 'terms', name: 'Terms', kind: 'text' }, new TextEncoder().encode('v2 text'), who);
  assert.equal(doc.version, 3);
  const terms = doc.agreements.find(a => a.id === 'terms');
  assert.equal(terms.version, 2);
  assert.equal(new TextDecoder().decode(await S.readAgreementFile(root, terms)), 'v2 text');
  assert.deepEqual(await S.listAgreementVersions(root), [1, 2, 3]);
  assert.deepEqual((await S.loadAgreements(root)).agreements.map(a => a.id).sort(), ['site', 'terms']);
  const files = await tree(root.kids.get('agreements'));
  assert.ok(files.includes('Terms v1.txt') && files.includes('Terms v2.txt'));
  await assert.rejects(S.saveAgreement(root, { version: 1, agreements: [] }, { id: 'x', name: 'X', kind: 'text' }, new Uint8Array([1]), who), e => e.code === 'conflict');
});
