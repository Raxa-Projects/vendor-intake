/* Vendor Intake seal: locks the vendor's submission with a passphrase.
   AES-256-GCM with a key from PBKDF2-SHA256. Browser WebCrypto only; no library.
   File layout: "VISUB1\n", 4-byte header length (little endian), header JSON, ciphertext.
   The header is bound to the ciphertext (additional data), so it can't be swapped. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.VISeal = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const MAGIC = 'VISUB1\n';
  const ITERATIONS = 600000;
  const MIN_ITER = 100000, MAX_ITER = 5000000;
  const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no I, O, 0, 1
  const enc = new TextEncoder(), dec = new TextDecoder();

  function b64(u8) { let s = ''; for (const b of u8) s += String.fromCharCode(b); return btoa(s); }
  function unb64(s) { const t = atob(s); const u = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) u[i] = t.charCodeAt(i); return u; }

  /* 12 characters, 60 bits, read out by phone as three groups of four. */
  function newPassphrase() {
    const r = crypto.getRandomValues(new Uint8Array(12));
    let s = '';
    for (const b of r) s += ALPHABET[b & 31];
    return s.slice(0, 4) + '-' + s.slice(4, 8) + '-' + s.slice(8);
  }
  function normalize(p) { return String(p || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); }
  function looksValid(p) { const n = normalize(p); return n.length === 12 && [...n].every(c => ALPHABET.includes(c)); }

  async function keyFrom(pass, salt, iter, usage) {
    const base = await crypto.subtle.importKey('raw', enc.encode(normalize(pass)), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, base, { name: 'AES-GCM', length: 256 }, false, [usage]);
  }

  async function seal(plain, pass, meta, opts) {
    if (!looksValid(pass)) throw new Error('Enter the 12-character passphrase you got by phone.');
    const iter = (opts && opts.iterations) || ITERATIONS;
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const header = enc.encode(JSON.stringify(Object.assign({}, meta || {}, { v: 1, kdf: 'PBKDF2-SHA256', iter, salt: b64(salt), iv: b64(iv), cipher: 'AES-256-GCM' })));
    const key = await keyFrom(pass, salt, iter, 'encrypt');
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: header }, key, plain));
    const magic = enc.encode(MAGIC);
    const len = new Uint8Array(4); new DataView(len.buffer).setUint32(0, header.length, true);
    const out = new Uint8Array(magic.length + 4 + header.length + ct.length);
    out.set(magic, 0); out.set(len, magic.length); out.set(header, magic.length + 4); out.set(ct, magic.length + 4 + header.length);
    return out;
  }

  /* Header only, no passphrase needed. Throws if it isn't a sealed submission. */
  function readHeader(u8) {
    const magic = enc.encode(MAGIC);
    if (u8.length < magic.length + 4 || !magic.every((b, i) => u8[i] === b)) throw new Error('This is not a Vendor Intake submission file.');
    const len = new DataView(u8.buffer, u8.byteOffset + magic.length, 4).getUint32(0, true);
    if (len > 4096 || magic.length + 4 + len > u8.length) throw new Error('This submission file is damaged.');
    const raw = u8.subarray(magic.length + 4, magic.length + 4 + len);
    let header;
    try { header = JSON.parse(dec.decode(raw)); } catch { throw new Error('This submission file is damaged.'); }
    if (header.v !== 1 || header.kdf !== 'PBKDF2-SHA256' || !(header.iter >= MIN_ITER && header.iter <= MAX_ITER)) throw new Error('This submission file was made by a version of Vendor Intake this one does not read.');
    return { header, raw, body: u8.subarray(magic.length + 4 + len) };
  }

  async function open(u8, pass) {
    const { header, raw, body } = readHeader(u8);
    const key = await keyFrom(pass, unb64(header.salt), header.iter, 'decrypt');
    try {
      const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(header.iv), additionalData: raw }, key, body);
      return { header, data: new Uint8Array(plain) };
    } catch {
      const e = new Error('That passphrase does not open this file, or the file was changed after the vendor made it.');
      e.code = 'bad-passphrase';
      throw e;
    }
  }

  return { MAGIC, ITERATIONS, newPassphrase, normalize, looksValid, seal, readHeader, open, b64, unb64 };
});
