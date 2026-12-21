/* The in-memory records folder the demo falls back to when the browser gives the page no private storage
   (a file opened from disk). The real store runs against it here, the same way the app does. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const S = require('../../src/js/store.js');
const M = require('../../src/js/memfolder.js');

const who = { name: 'Jane Doe', title: 'Office Manager' };
const settings = { schemaVersion: '1.0', kind: 'vendor-intake/settings', createdAt: '2026-12-15T10:00:00Z',
  company: { name: 'Sample Facilities Co' }, vendorTypes: ['service-provider'], fmcsaLookups: false, trackAllPolicies: false,
  approvals: { exceptionApprovers: 1, tier3SecondSignoff: false } };
const invite = { type: 'invited', at: '2026-12-15T10:00:00.000Z', vendorId: 'V-0001', vendorName: 'Sample HVAC Co', vendorType: 'service-provider', by: who, formId: 'V-0001-x' };

test('the store sets up a records folder in memory and finds it again', async () => {
  const root = M.create('Vendor Records (demo)');
  assert.equal(await S.isRecordsFolder(root), false, 'an empty folder is not a records folder yet');
  await S.initFolder(root, settings);
  assert.equal(await S.isRecordsFolder(root), true);
  assert.equal((await S.readSettings(root)).company.name, 'Sample Facilities Co');
  const top = (await S.listNames(root)).filter(e => e.kind === 'directory').map(e => e.name).sort();
  assert.deepEqual(top, ['1 New', '2 In Progress', '3 Failed', '4 Complete', '_locks', 'agreements', 'invites', 'rules']);
});

test('a file reads back as the bytes that were written, and a second write replaces the first', async () => {
  const root = M.create('r');
  const pdf = new Uint8Array([37, 80, 68, 70, 0, 255, 10]);
  await S.writeBytes(root, 'w9.pdf', pdf);
  assert.deepEqual([...await S.readBytes(root, 'w9.pdf')], [37, 80, 68, 70, 0, 255, 10]);
  await S.writeJson(root, 'note.json', { text: 'a first, much longer note' });
  await S.writeJson(root, 'note.json', { text: 'second' });
  assert.deepEqual(await S.readJson(root, 'note.json'), { text: 'second' });
});

test('a vendor folder moves to another status folder with its files, and leaves nothing behind', async () => {
  const root = M.create('r');
  await S.initFolder(root, settings);
  const v = await S.createVendor(root, invite);
  await S.writeBytes(await v.handle.getDirectoryHandle('documents', { create: true }), 'coi.pdf', new Uint8Array([1, 2, 3]));
  const moved = await S.moveVendor(root, { id: 'V-0001', folder: '1 New', dirName: v.dirName, handle: v.handle }, '2 In Progress');
  assert.deepEqual(await S.listNames(await root.getDirectoryHandle('1 New')), []);
  assert.deepEqual([...await S.readBytes(await moved.handle.getDirectoryHandle('documents'), 'coi.pdf')], [1, 2, 3]);
});

test('two in-memory folders never share records', async () => {
  const a = M.create('a'), b = M.create('b');
  await S.initFolder(a, settings);
  assert.equal(await S.isRecordsFolder(b), false);
});

/* The stand-in has to fail the way a real folder fails, or a bug would show up in a real folder and not in the demo. */
const rejectsWith = (promise, name) => assert.rejects(promise, e => e.name === name, 'expected ' + name);

test('a folder that was moved away stops working through its old handle, as a real one does', async () => {
  const root = M.create('r');
  await S.initFolder(root, settings);
  const v = await S.createVendor(root, invite);
  await S.moveVendor(root, { id: 'V-0001', folder: '1 New', dirName: v.dirName, handle: v.handle }, '2 In Progress');
  await rejectsWith(v.handle.getFileHandle('late.json', { create: true }), 'NotFoundError');
  await rejectsWith(S.listNames(v.handle), 'NotFoundError');
});

test('a file that was removed can no longer be read or written through its old handle', async () => {
  const root = M.create('r');
  await S.writeBytes(root, 'lock.json', new Uint8Array([1]));
  const fh = await root.getFileHandle('lock.json');
  await root.removeEntry('lock.json');
  assert.deepEqual(await S.listNames(root), []);
  await rejectsWith(fh.getFile(), 'NotFoundError');
  await rejectsWith(fh.createWritable(), 'NotFoundError');
});

test('removing what is not there, or a folder that still holds files, is refused', async () => {
  const root = M.create('r');
  await S.writeBytes(await root.getDirectoryHandle('docs', { create: true }), 'a.pdf', new Uint8Array([1]));
  await rejectsWith(root.removeEntry('nothing'), 'NotFoundError');
  await rejectsWith(root.removeEntry('docs'), 'InvalidModificationError');
  assert.deepEqual((await S.listNames(root)).map(e => e.name), ['docs']);
  await root.removeEntry('docs', { recursive: true });
  assert.deepEqual(await S.listNames(root), []);
});

test('a folder is never handed back as a file, nor a file as a folder', async () => {
  const root = M.create('r');
  await root.getDirectoryHandle('docs', { create: true });
  await S.writeBytes(root, 'note.txt', new Uint8Array([1]));
  await rejectsWith(root.getFileHandle('docs'), 'TypeMismatchError');
  await rejectsWith(root.getFileHandle('docs', { create: true }), 'TypeMismatchError');
  await rejectsWith(root.getDirectoryHandle('note.txt'), 'TypeMismatchError');
});

test('names a real folder refuses are refused here too', async () => {
  const root = M.create('r');
  for (const bad of ['', '.', '..', 'a/b', 'a\\b']) {
    await rejectsWith(root.getFileHandle(bad, { create: true }), 'TypeError');
    await rejectsWith(root.getDirectoryHandle(bad, { create: true }), 'TypeError');
  }
  assert.deepEqual(await S.listNames(root), []);
});

test('a file keeps its old contents until the writer is closed, and writes join in order', async () => {
  const root = M.create('r');
  await S.writeBytes(root, 'a.txt', new TextEncoder().encode('old'));
  const fh = await root.getFileHandle('a.txt');
  const w = await fh.createWritable();
  await w.write('new ');
  await w.write('text');
  assert.equal(await (await fh.getFile()).text(), 'old');
  await w.close();
  assert.equal(await (await fh.getFile()).text(), 'new text');
});

test('text outside plain English survives in file contents and in names', async () => {
  const root = M.create('r');
  await S.writeJson(root, 'Café Niño 日本.json', { name: 'Société Générale — 日本 ✓' });
  assert.deepEqual((await S.listNames(root)).map(e => e.name), ['Café Niño 日本.json']);
  assert.deepEqual(await S.readJson(root, 'Café Niño 日本.json'), { name: 'Société Générale — 日本 ✓' });
});

test('writing part of a larger buffer stores only that part, and later changes to the buffer do not reach the file', async () => {
  const root = M.create('r');
  const big = new Uint8Array([9, 9, 1, 2, 3, 9]);
  await S.writeBytes(root, 'part.bin', big.subarray(2, 5));
  big.fill(7);
  assert.deepEqual([...await S.readBytes(root, 'part.bin')], [1, 2, 3]);
});

test('bytes read from a file are a copy: changing them does not change the file', async () => {
  const root = M.create('r');
  await S.writeBytes(root, 'a.bin', new Uint8Array([1, 2, 3]));
  (await S.readBytes(root, 'a.bin')).fill(0);
  assert.deepEqual([...await S.readBytes(root, 'a.bin')], [1, 2, 3]);
});

test('a name that is not text is turned into text, as a real folder does', async () => {
  const root = M.create('r');
  await (await (await root.getFileHandle(123, { create: true })).createWritable()).close();
  assert.equal((await root.getFileHandle('123')).name, '123');
  assert.deepEqual((await S.listNames(root)).map(e => e.name), ['123']);
});

test('a writer that has been closed cannot write or close again', async () => {
  const root = M.create('r');
  const fh = await root.getFileHandle('a.txt', { create: true });
  const first = await fh.createWritable();
  await first.write('first');
  await first.close();
  await S.writeBytes(root, 'a.txt', new TextEncoder().encode('newer'));
  await rejectsWith(first.close(), 'TypeError');
  await rejectsWith(first.write('late'), 'TypeError');
  assert.equal(await (await fh.getFile()).text(), 'newer', 'the old writer did not overwrite the newer contents');
});
