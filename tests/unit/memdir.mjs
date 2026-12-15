/* In-memory stand-in for a File System Access directory handle, for Node tests. */
export function notFound() { const e = new Error('not found'); e.name = 'NotFoundError'; return e; }

export function memDir(name = 'root') {
  const kids = new Map();
  const self = {
    kind: 'directory', name, kids,
    async getDirectoryHandle(n, o = {}) {
      if (!kids.has(n)) { if (!o.create) throw notFound(); kids.set(n, memDir(n)); }
      const k = kids.get(n); if (k.kind !== 'directory') throw new Error('TypeMismatchError'); return k;
    },
    async getFileHandle(n, o = {}) {
      if (!kids.has(n)) {
        if (!o.create) throw notFound();
        kids.set(n, memFile(n));
      }
      const k = kids.get(n); if (k.kind !== 'file') throw new Error('TypeMismatchError'); return k;
    },
    async removeEntry(n, o = {}) {
      const k = kids.get(n);
      if (!k) throw notFound();
      if (k.kind === 'directory' && k.kids.size && !o.recursive) throw new Error('InvalidModificationError');
      kids.delete(n);
    },
    async *entries() { for (const e of [...kids]) yield e; }
  };
  return self;
}

export function memFile(name) {
  let data = new Uint8Array(0);
  const f = {
    kind: 'file', name,
    get bytes() { return data; },
    set bytes(v) { data = v; },
    async getFile() {
      const copy = data.slice();
      return { size: copy.length, text: async () => new TextDecoder().decode(copy), arrayBuffer: async () => copy.buffer.slice(copy.byteOffset, copy.byteOffset + copy.byteLength) };
    },
    async createWritable() {
      const parts = [];
      return {
        write: async (t) => { parts.push(typeof t === 'string' ? new TextEncoder().encode(t) : new Uint8Array(t.buffer ? t.buffer.slice(t.byteOffset, t.byteOffset + t.byteLength) : t)); },
        close: async () => { const n = parts.reduce((a, p) => a + p.length, 0); const out = new Uint8Array(n); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } data = out; }
      };
    }
  };
  return f;
}

/* Paths of every file under a directory, for assertions. */
export async function tree(d, prefix = '') {
  const out = [];
  for await (const [n, h] of d.entries()) {
    if (h.kind === 'directory') out.push(...await tree(h, prefix + n + '/'));
    else out.push(prefix + n);
  }
  return out.sort();
}
