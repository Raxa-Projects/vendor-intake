/* Vendor Intake zip and hashing: no outside library.
   Writes and reads "stored" (uncompressed) zip files, the same format
   Incident Intake uses for .xlsx. Reading only accepts what this tool writes. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.VIZip = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const CRC_T = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
    return t;
  })();
  function crc32(u8) {
    let c = 0xFFFFFFFF;
    for (let i = 0; i < u8.length; i++) c = CRC_T[(c ^ u8[i]) & 255] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }

  const enc = new TextEncoder();
  const dec = new TextDecoder();
  function bytes(data) {
    if (typeof data === 'string') return enc.encode(data);
    if (data instanceof Uint8Array) return data;
    if (data instanceof ArrayBuffer) return new Uint8Array(data);
    throw new Error('Zip entry data must be text or bytes.');
  }

  /* files: [{name, data}] -> Uint8Array. Names use forward slashes. */
  function zip(files, when) {
    const dt = when || new Date();
    const time = (dt.getHours() << 11) | (dt.getMinutes() << 5) | (dt.getSeconds() >> 1);
    const date = ((Math.max(dt.getFullYear(), 1980) - 1980) << 9) | ((dt.getMonth() + 1) << 5) | dt.getDate();
    const chunks = [], central = [];
    let off = 0;
    const seen = new Set();
    for (const f of files) {
      if (seen.has(f.name)) throw new Error('Duplicate file name in zip: ' + f.name);
      seen.add(f.name);
      const name = enc.encode(f.name), data = bytes(f.data), crc = crc32(data);
      const h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
      h.setUint16(10, time, true); h.setUint16(12, date, true); h.setUint32(14, crc, true);
      h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, name.length, true); h.setUint16(28, 0, true);
      chunks.push(new Uint8Array(h.buffer), name, data);
      const c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true);
      c.setUint16(10, 0, true); c.setUint16(12, time, true); c.setUint16(14, date, true); c.setUint32(16, crc, true);
      c.setUint32(20, data.length, true); c.setUint32(24, data.length, true); c.setUint16(28, name.length, true); c.setUint32(42, off, true);
      central.push(new Uint8Array(c.buffer), name);
      off += 30 + name.length + data.length;
    }
    const csize = central.reduce((n, a) => n + a.length, 0);
    const e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true);
    e.setUint32(12, csize, true); e.setUint32(16, off, true);
    return concat([...chunks, ...central, new Uint8Array(e.buffer)]);
  }

  function concat(parts) {
    const total = parts.reduce((n, p) => n + p.length, 0);
    const out = new Uint8Array(total);
    let o = 0;
    for (const p of parts) { out.set(p, o); o += p.length; }
    return out;
  }

  const MAX_ENTRIES = 500;
  /* Uint8Array -> [{name, data}]. Throws on anything this tool would not write. */
  function unzip(u8) {
    const v = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    let eocd = -1;
    for (let i = u8.length - 22; i >= Math.max(0, u8.length - 22 - 65535); i--) {
      if (v.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('Not a zip file.');
    const count = v.getUint16(eocd + 10, true);
    const cdOff = v.getUint32(eocd + 16, true);
    if (count > MAX_ENTRIES) throw new Error('Too many files in this zip.');
    const out = [];
    let p = cdOff;
    for (let i = 0; i < count; i++) {
      if (p + 46 > u8.length || v.getUint32(p, true) !== 0x02014b50) throw new Error('Damaged zip file.');
      const method = v.getUint16(p + 10, true);
      const crc = v.getUint32(p + 16, true);
      const size = v.getUint32(p + 20, true);
      const nlen = v.getUint16(p + 28, true), xlen = v.getUint16(p + 30, true), clen = v.getUint16(p + 32, true);
      const lho = v.getUint32(p + 42, true);
      const name = dec.decode(u8.subarray(p + 46, p + 46 + nlen));
      if (method !== 0) throw new Error('This zip uses compression. Vendor Intake only reads files it made.');
      if (lho + 30 > u8.length || v.getUint32(lho, true) !== 0x04034b50) throw new Error('Damaged zip file.');
      const start = lho + 30 + v.getUint16(lho + 26, true) + v.getUint16(lho + 28, true);
      if (start + size > u8.length) throw new Error('Damaged zip file.');
      const data = u8.slice(start, start + size);
      if (crc32(data) !== crc) throw new Error('A file inside the zip is damaged: ' + name);
      out.push({ name, data });
      p += 46 + nlen + xlen + clen;
    }
    return out;
  }

  async function sha256Hex(data) {
    const d = await crypto.subtle.digest('SHA-256', bytes(data));
    return Array.from(new Uint8Array(d), b => b.toString(16).padStart(2, '0')).join('');
  }

  /* Short code people can read aloud: first 16 hex digits in groups of 4. */
  function checkCode(hex) { return hex.slice(0, 16).match(/.{4}/g).join(' '); }

  function text(u8) { return dec.decode(u8); }

  return { crc32, zip, unzip, sha256Hex, checkCode, bytes, text, concat };
});
