/* The built files are committed and CI fails when they differ from a fresh build, so the build
   must not depend on how git checked the sources out. A Windows checkout can have CRLF line endings. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, writeFileSync, readdirSync, statSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const repo = fileURLToPath(new URL('../../', import.meta.url));
const filesUnder = (d) => readdirSync(d).flatMap(n => { const p = join(d, n); return statSync(p).isDirectory() ? filesUnder(p) : [p]; });

/* Copies what the build reads, rewrites every source file with the given line ending, builds, returns the output hashes. */
function buildWith(eol) {
  const dir = mkdtempSync(join(tmpdir(), 'vi-build-'));
  try {
    for (const p of ['src', 'samples', 'package.json', 'build.mjs']) cpSync(join(repo, p), join(dir, p), { recursive: true });
    for (const f of filesUnder(join(dir, 'src'))) writeFileSync(f, readFileSync(f, 'utf8').replace(/\r\n/g, '\n').replace(/\n/g, eol));
    execFileSync(process.execPath, ['build.mjs'], { cwd: dir, stdio: 'pipe' });
    return ['vendor-intake.html', 'vendor-form-sample.html'].map(n => createHash('sha256').update(readFileSync(join(dir, 'dist', n))).digest('hex'));
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

test('sources checked out with Windows line endings build the same files as with Unix line endings', () => {
  assert.deepEqual(buildWith('\r\n'), buildWith('\n'));
});
