import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const Z = require('../../src/js/zip.js');
const SEAL = require('../../src/js/seal.js');
const X = require('../../src/js/xlsx.js');

test('crc32 matches the standard check value', () => {
  assert.equal(Z.crc32(new TextEncoder().encode('123456789')), 0xCBF43926);
});

test('zip and unzip round trip text and bytes', () => {
  const bytes = new Uint8Array([0, 1, 2, 250, 255]);
  const z = Z.zip([{ name: 'a.json', data: '{"x":1}' }, { name: 'documents/w9.pdf', data: bytes }]);
  const out = Z.unzip(z);
  assert.deepEqual(out.map(e => e.name), ['a.json', 'documents/w9.pdf']);
  assert.equal(Z.text(out[0].data), '{"x":1}');
  assert.deepEqual([...out[1].data], [...bytes]);
});

test('unzip rejects damaged files and duplicate names', () => {
  const z = Z.zip([{ name: 'a.txt', data: 'hello world' }]);
  const bad = z.slice(); bad[37] ^= 0xff; // flip a byte inside the file data (after the 30-byte header and the name)
  assert.throws(() => Z.unzip(bad), /damaged/);
  assert.throws(() => Z.unzip(new Uint8Array(10)), /Not a zip/);
  assert.throws(() => Z.zip([{ name: 'a', data: '1' }, { name: 'a', data: '2' }]), /Duplicate/);
});

test('sha256 and the readable check code', async () => {
  const hex = await Z.sha256Hex('abc');
  assert.equal(hex, 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  assert.equal(Z.checkCode(hex), 'ba78 16bf 8f01 cfea');
});

test('passphrases are 12 readable characters in three groups', () => {
  for (let i = 0; i < 50; i++) {
    const p = SEAL.newPassphrase();
    assert.match(p, /^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
    assert.ok(SEAL.looksValid(p));
    assert.ok(SEAL.looksValid(p.toLowerCase().replace(/-/g, ' ')), 'case and separators do not matter');
  }
  assert.equal(SEAL.looksValid('ABCD-EFGH-IJK0'), false, 'I and 0 are never used');
});

test('seal and open round trip; a wrong passphrase or a changed byte fails', async () => {
  const plain = new TextEncoder().encode('made-up submission');
  const pass = 'ABCD-EFGH-JKLM';
  const sealed = await SEAL.seal(plain, pass, { vendorId: 'V-0007', formId: 'V-0007-abc' }, { iterations: 100000 });
  const h = SEAL.readHeader(sealed).header;
  assert.equal(h.vendorId, 'V-0007');
  assert.equal(h.cipher, 'AES-256-GCM');
  assert.equal(new TextDecoder().decode(sealed).includes('made-up submission'), false, 'plain text is not visible');
  const opened = await SEAL.open(sealed, 'abcd efgh jklm');
  assert.equal(new TextDecoder().decode(opened.data), 'made-up submission');
  await assert.rejects(SEAL.open(sealed, 'ABCD-EFGH-JKLN'), e => e.code === 'bad-passphrase');
  const tampered = sealed.slice(); tampered[tampered.length - 5] ^= 1;
  await assert.rejects(SEAL.open(tampered, pass), e => e.code === 'bad-passphrase');
});

test('the header can not be swapped to another vendor', async () => {
  const sealed = await SEAL.seal(new Uint8Array([1, 2, 3]), 'ABCD-EFGH-JKLM', { vendorId: 'V-0001' }, { iterations: 100000 });
  const text = new TextDecoder('latin1').decode(sealed);
  const swapped = new Uint8Array([...text.replace('V-0001', 'V-0002')].map(c => c.charCodeAt(0)));
  assert.equal(SEAL.readHeader(swapped).header.vendorId, 'V-0002');
  await assert.rejects(SEAL.open(swapped, 'ABCD-EFGH-JKLM'), e => e.code === 'bad-passphrase');
});

test('seal refuses a passphrase that is not the 12-character kind', async () => {
  await assert.rejects(SEAL.seal(new Uint8Array([1]), 'password'), /12-character/);
  assert.throws(() => SEAL.readHeader(new TextEncoder().encode('PK not ours')), /not a Vendor Intake submission/);
});

test('xlsx is a zip with a sheet, and formula-like text stays text', () => {
  const book = X.xlsx([{ name: 'Vendors', rows: [['ID', 'Name'], ['V-0001', '=HYPERLINK("x")'], [1, null]] }]);
  const files = Z.unzip(book).map(e => e.name);
  assert.ok(files.includes('xl/worksheets/sheet1.xml'));
  const sheet = Z.text(Z.unzip(book).find(e => e.name === 'xl/worksheets/sheet1.xml').data);
  assert.match(sheet, /'=HYPERLINK/);
  assert.match(sheet, /<v>1<\/v>/);
});
