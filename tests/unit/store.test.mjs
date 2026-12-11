import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const S = require('../../src/js/store.js');
const R = require('../../src/js/rules.js');
const sample = require('../../samples/insurance-requirements.sample.json');

/* In-memory stand-in for a File System Access directory handle. */
function notFound() { const e = new Error('not found'); e.name = 'NotFoundError'; return e; }
function memDir(name = 'root') {
  const kids = new Map();
  return {
    kind: 'directory', name, kids,
    async getDirectoryHandle(n, o = {}) {
      if (!kids.has(n)) { if (!o.create) throw notFound(); kids.set(n, memDir(n)); }
      const k = kids.get(n); if (k.kind !== 'directory') throw new Error('TypeMismatchError'); return k;
    },
    async getFileHandle(n, o = {}) {
      if (!kids.has(n)) {
        if (!o.create) throw notFound();
        let data = '';
        kids.set(n, { kind: 'file', name: n,
          async getFile() { return { text: async () => data }; },
          async createWritable() { let buf = ''; return { write: async (t) => { buf += t; }, close: async () => { data = buf; } }; } });
      }
      return kids.get(n);
    },
    async *entries() { for (const e of kids) yield e; }
  };
}

const settings = { schemaVersion: '1.0', kind: 'vendor-intake/settings', createdAt: '2026-12-11T10:00:00Z',
  company: { name: 'Sample Facilities Co' }, vendorTypes: ['service-provider'], fmcsaLookups: false, trackAllPolicies: false,
  approvals: { exceptionApprovers: 1, tier3SecondSignoff: false } };

test('initFolder builds the tree and never replaces settings', async () => {
  const root = memDir();
  assert.equal(await S.isRecordsFolder(root), false);
  const r1 = await S.initFolder(root, settings);
  assert.equal(r1.created, true);
  for (const n of ['rules', 'agreements', 'invites', '_locks', '1 New', '2 In Progress', '3 Failed', '4 Complete'])
    assert.ok(root.kids.has(n), n);
  assert.ok(root.kids.get('rules').kids.has('insurance-requirements'));
  const r2 = await S.initFolder(root, { ...settings, company: { name: 'Other' } });
  assert.equal(r2.created, false);
  assert.equal((await S.readSettings(root)).company.name, 'Sample Facilities Co');
});

test('requirements load the sample until a version is saved, then the newest', async () => {
  const root = memDir();
  await S.initFolder(root, settings);
  const cur = await S.loadCurrentRequirements(root, sample);
  assert.equal(cur.version, 0);
  cur.groups[0].lines[0].limits[0].target = 999; // copy, not the sample itself
  assert.equal(sample.groups[0].lines[0].limits[0].target, 1_000_000);

  const who = { name: 'Pat Example', title: 'Risk Manager' };
  const v1 = R.nextVersion(sample, sample.groups, who, 'first');
  assert.equal(await S.saveRequirementsVersion(root, v1), 'v0001.json');
  const v2 = R.nextVersion(v1, v1.groups, who, 'second');
  await S.saveRequirementsVersion(root, v2);
  assert.deepEqual(await S.listVersions(root), [1, 2]);
  assert.equal((await S.loadCurrentRequirements(root, sample)).changeNote, 'second');
  assert.equal((await S.loadRequirementsVersion(root, 1)).changeNote, 'first');
});

test('saving never overwrites: a second reviewer saving the same number gets a conflict', async () => {
  const root = memDir();
  await S.initFolder(root, settings);
  const who = { name: 'Pat Example', title: 'Risk Manager' };
  const mine = R.nextVersion(sample, sample.groups, who, 'mine');
  const theirs = R.nextVersion(sample, sample.groups, { name: 'Lee Sample', title: 'Buyer' }, 'theirs');
  await S.saveRequirementsVersion(root, theirs);
  await assert.rejects(S.saveRequirementsVersion(root, mine), (e) => e.code === 'conflict');
  assert.equal((await S.loadRequirementsVersion(root, 1)).changeNote, 'theirs');
  const skip = { ...R.nextVersion(sample, sample.groups, who, 'skip'), version: 5 };
  await assert.rejects(S.saveRequirementsVersion(root, skip), (e) => e.code === 'conflict');
});
