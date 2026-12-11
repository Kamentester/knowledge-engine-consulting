import {createHash} from 'node:crypto';
import {constants as C, type BigIntStats} from 'node:fs';
import {lstat, mkdir, mkdtemp, open, readdir, realpath, rm} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {dirname, isAbsolute, join, relative, resolve, sep} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {need} from './argument-validation.ts';
import {documentStamp} from './workspace-lifecycle.ts';

const posix = createRequire(import.meta.url)('./build/Release/ke_fsync.node') as {
  flush(fd: number): void;
  renameNew(from: string, to: string): void;
};
const format = 'knowledge-consulting-backup-v1';
const maxEntries = 100_000, maxIndex = 32 * 1024 * 1024;
type Entry = {path: string; stamp: string; sha256?: string};
const exists = (path: string) => lstat(path).catch(e => { if (e.code !== 'ENOENT') throw e; return null; });
const identity = (st: BigIntStats) => [st.dev, st.ino, st.size, st.mtimeNs, st.ctimeNs].join(':');
const owned = (st: BigIntStats) => st.uid === BigInt(process.getuid!());

async function syncDirectory(path: string) {
  const fd = await open(path, C.O_RDONLY | C.O_DIRECTORY | C.O_NOFOLLOW);
  try { posix.flush(fd.fd); } finally { await fd.close(); }
}

async function transfer(from: string, to: string, stamp: string, buffer: Buffer) {
  const input = await open(from, C.O_RDONLY | C.O_NOFOLLOW | C.O_NONBLOCK);
  try {
    const st = await input.stat({bigint: true});
    need(owned(st) && documentStamp(st) === stamp, 'Source file changed during recovery');
    const output = await open(to, 'wx', 0o600);
    try {
      const hash = createHash('sha256');
      let remaining = st.size;
      while (remaining > 0n) {
        const {bytesRead} = await input.read(buffer, 0, Number(remaining < BigInt(buffer.length) ? remaining : BigInt(buffer.length)), null);
        need(bytesRead > 0, 'Incomplete recovery read');
        remaining -= BigInt(bytesRead);
        hash.update(buffer.subarray(0, bytesRead));
        for (let i = 0; i < bytesRead;) {
          const {bytesWritten} = await output.write(buffer, i, bytesRead - i);
          need(bytesWritten > 0, 'Incomplete recovery write');
          i += bytesWritten;
        }
      }
      need(documentStamp(await input.stat({bigint: true})) === stamp, 'Source file changed during recovery');
      posix.flush(output.fd);
      return hash.digest('hex');
    } finally { await output.close(); }
  } finally { await input.close(); }
}

async function scan(root: string, dest?: string): Promise<Entry[]> {
  const entries: Entry[] = [];
  const buffer = dest ? Buffer.allocUnsafe(1024 * 1024) : undefined;
  async function visit(path: string, depth: number) {
    need(entries.length < maxEntries && depth <= 64, 'Recovery tree exceeds entry or depth limit');
    const src = join(root, path), st = await lstat(src, {bigint: true});
    need(owned(st) && (st.isDirectory() || st.isFile() && st.nlink === 1n), 'Recovery accepts only owned directories and unlinked regular files');
    const stamp = identity(st), entry: Entry = {path, stamp};
    entries.push(entry);
    if (st.isDirectory()) {
      const output = dest && join(dest, path);
      if (output) await mkdir(output, {mode: 0o700});
      for (const name of (await readdir(src)).sort()) await visit(join(path, name), depth + 1);
      if (output) await syncDirectory(output);
    } else if (dest && buffer) entry.sha256 = await transfer(src, join(dest, path), stamp, buffer);
    need(identity(await lstat(src, {bigint: true})) === stamp, 'Source tree changed during recovery');
  }
  need((await lstat(root)).isDirectory(), 'Expected an owned recovery directory');
  await visit('', 0);
  return entries;
}

async function copyTree(source: string, dest: string) {
  const copied = await scan(source, dest), current = await scan(source);
  need(copied.length === current.length && copied.every(({path, stamp}, i) =>
    path === current[i].path && stamp === current[i].stamp), 'Source tree changed during recovery');
  return copied;
}

async function readIndex(path: string) {
  const fd = await open(path, C.O_RDONLY | C.O_NOFOLLOW | C.O_NONBLOCK);
  try {
    const st = await fd.stat({bigint: true});
    need(owned(st) && st.isFile() && st.nlink === 1n && st.size <= BigInt(maxIndex), 'Invalid recovery inventory file');
    const data = Buffer.alloc(Number(st.size));
    let offset = 0;
    while (offset < data.length) {
      const {bytesRead} = await fd.read(data, offset, data.length - offset, offset);
      need(bytesRead > 0, 'Incomplete recovery inventory');
      offset += bytesRead;
    }
    need(identity(await fd.stat({bigint: true})) === identity(st), 'Recovery inventory changed');
    return JSON.parse(data.toString('utf8'));
  } finally { await fd.close(); }
}

async function writeIndex(path: string, home: string, entries: Entry[]) {
  const data = JSON.stringify({format, home, entries}) + '\n';
  need(Buffer.byteLength(data) <= maxIndex, 'Recovery inventory exceeds size limit');
  const fd = await open(path, 'wx', 0o600);
  try { await fd.writeFile(data); posix.flush(fd.fd); } finally { await fd.close(); }
}

async function checkDatabases(tree: string, entries: Entry[]) {
  const files = new Map(entries.filter(e => e.sha256).map(e => [e.path, e.stamp]));
  for (const path of files.keys()) {
    const foundation = path === '.foundations/library.sqlite';
    const project = /^projects\/[a-f0-9]{32}\/ledger\.sqlite$/.test(path);
    if (!foundation && !project && path !== '.user-model/model.sqlite') continue;
    const table = foundation ? 'foundational_books' : project ? 'document_intake' : undefined;
    const folder = foundation ? 'foundational documents' : join(dirname(path), 'documents');
    const db = new DatabaseSync(join(tree, path));
    try {
      db.exec('PRAGMA trusted_schema=OFF; PRAGMA synchronous=FULL;');
      const checks = db.prepare('PRAGMA integrity_check').all();
      need(checks.length === 1 && checks[0].integrity_check === 'ok', `SQLite integrity check failed: ${path}`);
      if (table && db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name=?").get(table)) {
        // Rebind only originals that still match the indexed stamp at backup time.
        const updates = [];
        for (const {name, stamp} of db.prepare(`SELECT name, stamp FROM ${table}`).iterate()) {
          if (typeof name !== 'string' || name === '.' || name === '..' || name.includes('/') || name.includes('\0')) continue;
          const original = join(folder, name);
          if (files.get(original) !== stamp) continue;
          updates.push({name, stamp: documentStamp(await lstat(join(tree, original), {bigint: true}))});
        }
        if (updates.length) {
          db.exec('BEGIN IMMEDIATE');
          const update = db.prepare(`UPDATE ${table} SET stamp=? WHERE name=?`);
          for (const {name, stamp} of updates) update.run(stamp, name);
          db.exec('COMMIT');
        }
      }
    } finally { db.close(); }
    await syncDirectory(join(tree, dirname(path)));
  }
}

function within(root: string, path: string) {
  const rel = relative(root, path);
  return rel === '' || (!isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep));
}


async function checkSource(source: string, destinationParent: string, engine: boolean) {
  const st = await lstat(source, {bigint: true});
  need(st.isDirectory() && owned(st), 'Expected an owned recovery directory');
  if (engine) {
    for (const name of ['projects', 'foundational documents']) {
      const child = await exists(join(source, name));
      need(child?.isDirectory(), 'Expected a consulting engine home with a project registry and foundational folder');
    }
  }
  for (let path = destinationParent;; path = dirname(path)) {
    const ancestor = await lstat(path, {bigint: true});
    need(st.dev !== ancestor.dev || st.ino !== ancestor.ino, 'Keep the backup and engine home in separate trees');
    if (path === dirname(path)) break;
  }
}
export async function recover(command: 'backup' | 'restore', home: string, backup: string) {
  need(isAbsolute(backup) && !backup.includes('\0'), 'Supply a canonical absolute backup path');
  backup = resolve(backup);
  need(!within(home, backup) && !within(backup, home), 'Keep the backup and engine home in separate trees');
  for (const path of [home, backup]) {
    const parent = dirname(path);
    need(await realpath(parent) === parent, 'Use canonical paths with existing parents');
  }
  const dest = command === 'backup' ? backup : home;
  need(!await exists(dest), 'Recovery destination already exists; nothing was overwritten');
  await checkSource(command === 'backup' ? home : backup, dirname(dest), command === 'backup');
  const stage = await mkdtemp(join(dirname(dest), '.ke-recovery-'));
  try {
    const tree = join(stage, 'tree');
    if (command === 'backup') {
      const entries = await copyTree(home, tree);
      await writeIndex(join(stage, 'inventory.json'), home, entries);
      await syncDirectory(stage);
      posix.renameNew(stage, backup);
      await syncDirectory(dirname(backup));
      return {status: 'backed-up', home, backup, entries: entries.length};
    }
    const stats = await lstat(backup, {bigint: true});
    need(stats.isDirectory() && owned(stats) && (stats.mode & 0o077n) === 0n, 'Expected an owned private backup directory');
    const index = await readIndex(join(backup, 'inventory.json'));
    need(index?.format === format && index.home === home && Array.isArray(index.entries), 'Backup format or original engine home differs');
    const copied = await copyTree(join(backup, 'tree'), tree);
    const entries: Entry[] = index.entries;
    need(entries.length === copied.length && copied.every(({path, sha256}, i) =>
      entries[i]?.path === path && entries[i]?.sha256 === sha256 &&
      typeof entries[i]?.stamp === 'string' && /^\d+:\d+:\d+:-?\d+:-?\d+$/.test(entries[i].stamp)), 'Backup inventory or checksum differs');
    await checkDatabases(tree, entries);
    await syncDirectory(tree);
    await syncDirectory(stage);
    posix.renameNew(tree, home);
    await syncDirectory(dirname(home));
    return {status: 'restored', home, backup, entries: entries.length};
  } finally { await rm(stage, {recursive: true, force: true}); }
}
