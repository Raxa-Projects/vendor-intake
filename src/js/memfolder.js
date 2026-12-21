/* Vendor Intake in-memory records folder.
   A stand-in for a File System Access directory handle, with the handle methods the store uses.
   The demo falls back to it when the browser gives the page no private storage, which is what
   happens when vendor-intake.html is opened from a file on disk. Nothing here is kept: closing
   or reloading the tab clears it.

   It fails the way a real folder fails (same error names, same refused names, removed entries are
   gone for every handle, a closed writer cannot be used again), so a bug shows up in the demo as
   it would in a real folder. What it leaves out, none of it used by the app:
   - getFile() returns only name, size, text() and arrayBuffer(), not a real File or Blob.
   - write() takes text or bytes only: no Blob, no { type: 'write' } form, no keepExistingData.
   - A file with an open writer can still be removed (a real folder refuses until it is closed).
   - Handles have no keys(), values(), resolve(), isSameEntry() or permission methods.
   - Errors are plain Errors with the real names, not DOMExceptions. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.VIMemFolder = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* Errors carry the names the real handles use; the store tells "not found" apart by name. */
  function fail(name, message) { const e = new Error(message); e.name = name; return e; }

  function toBytes(data) {
    if (typeof data === 'string') return new TextEncoder().encode(data);
    if (data instanceof ArrayBuffer) return new Uint8Array(data.slice(0));
    if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength));
    throw fail('TypeError', 'Only text and bytes can be written to a file.');
  }

  /* A name is turned into text first, as a real folder does, then refused if a real folder would refuse it. */
  function clean(n) {
    n = String(n);
    if (n === '' || n === '.' || n === '..' || /[\/\\]/.test(n)) throw fail('TypeError', 'That name is not allowed.');
    return n;
  }

  /* A handle is a path into one tree, as a real handle is a path on disk. Every call looks the
     path up again, so a handle to something removed or moved away fails with NotFoundError
     instead of quietly working on a detached copy. */
  function find(tree, path, kind) {
    let node = tree;
    for (const part of path) {
      node = node.kind === 'directory' ? node.kids.get(part) : undefined;
      if (!node) throw fail('NotFoundError', path.join('/') + ' was not found.');
    }
    if (node.kind !== kind) throw fail('TypeMismatchError', (path.join('/') || 'This entry') + ' is not a ' + kind + '.');
    return node;
  }

  function fileHandle(tree, path) {
    const name = path[path.length - 1];
    return {
      kind: 'file', name,
      async getFile() {
        const bytes = find(tree, path, 'file').bytes;   // replaced whole on every save, never changed in place
        return { name, size: bytes.length, text: async () => new TextDecoder().decode(bytes), arrayBuffer: async () => bytes.buffer.slice(0) };
      },
      /* Like the real thing, nothing is saved until close(), and a new writer replaces the old contents. */
      async createWritable() {
        find(tree, path, 'file');
        const parts = [];
        let closed = false;
        const stillOpen = () => { if (closed) throw fail('TypeError', 'This writer is closed.'); };
        return {
          async write(data) { stillOpen(); parts.push(toBytes(data)); },
          async close() {
            stillOpen(); closed = true;
            const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
            let at = 0;
            for (const p of parts) { out.set(p, at); at += p.length; }
            find(tree, path, 'file').bytes = out;
          }
        };
      }
    };
  }

  function dirHandle(tree, path, name) {
    const handleFor = (n, kind) => kind === 'directory' ? dirHandle(tree, path.concat(n), n) : fileHandle(tree, path.concat(n));
    function child(n, kind, o) {
      n = clean(n);
      const kids = find(tree, path, 'directory').kids;
      if (!kids.has(n)) {
        if (!(o && o.create)) throw fail('NotFoundError', n + ' was not found.');
        kids.set(n, kind === 'directory' ? { kind, kids: new Map() } : { kind, bytes: new Uint8Array(0) });
      }
      if (kids.get(n).kind !== kind) throw fail('TypeMismatchError', n + ' is not a ' + kind + '.');
      return handleFor(n, kind);
    }
    return {
      kind: 'directory', name,
      async getDirectoryHandle(n, o) { return child(n, 'directory', o); },
      async getFileHandle(n, o) { return child(n, 'file', o); },
      async removeEntry(n, o) {
        n = clean(n);
        const kids = find(tree, path, 'directory').kids, k = kids.get(n);
        if (!k) throw fail('NotFoundError', n + ' was not found.');
        if (k.kind === 'directory' && k.kids.size && !(o && o.recursive)) throw fail('InvalidModificationError', n + ' is not empty.');
        kids.delete(n);
      },
      async *entries() {
        for (const [n, k] of [...find(tree, path, 'directory').kids]) yield [n, handleFor(n, k.kind)];
      }
    };
  }

  function create(name) { return dirHandle({ kind: 'directory', kids: new Map() }, [], name); }

  return { create };
});
