import { spawnSync } from 'node:child_process';
import { closeSync, mkdtempSync, openSync, readSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** Refuses a file by its name: a database folder, an .env, a secret. */
export function assertNotPrivate(path: string): void {
  const normalized = path.replaceAll('\\', '/').toLowerCase();
  const filename = normalized.split('/').at(-1)!;
  if (normalized.startsWith('var/') || normalized.split('/').includes('backups') || normalized.startsWith('uploads/')
    || /\.secret(?:$|[.-])/.test(filename) || /secret.*\.json$/.test(filename)
    || filename === '.env' || (filename.startsWith('.env.') && filename !== '.env.example')) {
    throw new Error('refusing private runtime or credential file: ' + path);
  }
}

/** Inspect bounded chunks from a staged blob, which may be large: no database, and no password hash in an export or a config. */
function inspect(path: string, file: string): void {
  const normalized = path.replaceAll('\\', '/').toLowerCase();
  const mayHoldHashes = normalized.startsWith('export/') || /\.(?:json|txt|conf)$/.test(normalized);
  const fd = openSync(file, 'r');
  const buffer = Buffer.alloc(64 * 1024);
  let first = true, tail = '';
  try {
    for (;;) {
      const n = readSync(fd, buffer, 0, buffer.length, null);
      if (!n) break;
      const raw = buffer.subarray(0, n).toString('latin1');
      const text = tail + raw;
      if ((first && raw.startsWith('SQLite format 3\x00')) || (mayHoldHashes && /\$(?:argon2(?:id|i|d)?|pbkdf2-sha256)\$/.test(text))) {
        throw new Error('refusing private database or credential bytes: ' + path);
      }
      first = false;
      tail = text.slice(-64);
    }
  } finally { closeSync(fd); }
}

export function checkStaged(options: { cwd?: string; env?: NodeJS.ProcessEnv; paths?: string[] } = {}): number {
  const { cwd, env } = options;
  const paths = spawnSync('git', ['diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z', '--', ...(options.paths ?? [])], { cwd, env, encoding: 'utf8' });
  if (paths.status !== 0) throw new Error('cannot enumerate staged files');
  const files = paths.stdout.split('\0').filter(Boolean);
  const scratch = mkdtempSync(join(tmpdir(), 'hearth-staged-'));
  try {
    for (const path of files) {
      assertNotPrivate(path);
      const blob = join(scratch, 'blob');
      const fd = openSync(blob, 'w', 0o600);
      let result;
      try { result = spawnSync('git', ['show', ':' + path], { cwd, env, stdio: ['ignore', fd, 'pipe'] }); }
      finally { closeSync(fd); }
      if (result.status !== 0) throw new Error('cannot inspect staged file');
      inspect(path, blob);
    }
  } finally { rmSync(scratch, { recursive: true, force: true }); }
  return files.length;
}

if (import.meta.main) {
  try {
    const count = checkStaged();
    console.log('private-file sweep: inspected ' + count + ' staged files' +
      (count === 0 ? ' (empty index; no files to commit)' : ''));
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'private-file sweep failed');
    process.exitCode = 1;
  }
}
