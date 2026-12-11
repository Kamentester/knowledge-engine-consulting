import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createRequire} from 'node:module';
import {DatabaseSync} from 'node:sqlite';
import {fileURLToPath} from 'node:url';
import {confirmUserModelProposal} from './user-working-model.ts';

const cli = fileURLToPath(new URL('./workspace-cli.ts', import.meta.url));
function setup(t) {
  const root = mkdtempSync(join(realpathSync(tmpdir()), 'ke-recovery-test-'));
  t.after(() => rmSync(root, {recursive:true, force:true}));
  const home = join(root, 'engine'), backup = join(root, 'backup');
  const env = {...process.env};
  delete env.KNOWLEDGE_PROJECT;
  delete env.KE_PARSER_PYTHON;
  const run = (args, options = {}) => spawnSync(process.execPath, [cli, '--home', options.home ?? home, ...args], {
    env: {...env, ...options.env}, encoding:'utf8', timeout:15_000
  });
  const cliJSON = (...args) => {
    const r = run(args);
    assert.equal(r.status, 0, r.error?.message ?? r.stderr);
    return JSON.parse(r.stdout);
  };
  const reject = (args, message, options) => {
    const result = run(args, options);
    assert.equal(result.status, 1, result.error?.message ?? result.stdout);
    assert.match(JSON.parse(result.stderr).error, message);
  };
  const input = (name, data) => {
    const path = join(root, name + '.json');
    writeFileSync(path, JSON.stringify(data));
    return path;
  };
  return {root, home, backup, cliJSON, reject, input};
}

function history(project) {
  const db = new DatabaseSync(join(project.root, 'ledger.sqlite'), {readOnly:true});
  try { return db.prepare('SELECT revision, record FROM guided_consulting ORDER BY revision').all(); }
  finally { db.close(); }
}

test('offline restore rolls back an engine home with its results, citations, and shared state', async t => {
  const {root, home, backup, cliJSON: ke, reject, input} = setup(t);
  const project = ke('create', 'Approval queues', '--purpose', 'Locate delays in invoice approvals');
  const other = ke('create', 'Other work', '--purpose', 'Track a separate queue');
  const original = join(project.document_folder, 'invoice-log.md');
  const otherOriginal = join(other.document_folder, 'other.md');
  const originalText = '# Synthetic log\n\nThree invoices waited two days for second approval.\n';
  writeFileSync(original, originalText);
  writeFileSync(otherOriginal, 'The queue has five items.');
  ke('documents', other.id, 'sync');
  writeFileSync(otherOriginal, 'The queue has seven items.');
  writeFileSync(join(project.foundational_folder, 'queue-tracing.md'), '# Trace queues\n\nCompare wait times at each handoff.\n');
  const {books:[{book}]} = ke('foundations', 'sync');
  const {nodes:[{id:unit}]} = ke('foundations', 'outline', book);
  const packet = ke('foundations', 'prepare', book, unit);
  const passage = packet.passages.find(p => p.text.includes('Compare wait times'));
  const method = input('method', {packet:packet.packet, factoids:[{
    kind:'method', statement:'Compare wait times at handoffs.', scope:'Use with timestamps.', passages:[passage.number]
  }]});
  const {stored:[id]} = ke('foundations', 'complete', book, unit, '--file', method);
  const preference = input('preference', {operation:'set', key:'summary-format', category:'deliverables',
    preference:'Put the decision first.', source:'user-statement', basis:'The user requested this format.'});
  const proposal = ke('user-model', 'propose', '--expected', '0', '--file', preference);
  await confirmUserModelProposal(home, proposal.id, async () => true);
  const receipts = ke('user-model', 'history');
  const run = (...args) => ke('run', project.id, ...args);
  const {matches:[match]} = run('data', 'search', 'invoices');
  const ref = {book:match.book, version:match.version, passage:match.passage};
  const locator = input('citation', ref);
  const {revision} = run('consult', 'next');
  const plan = input('plan', {approach:'Check second approval.', foundations:[{id, application:'Compare handoffs.'}],
    workspace_refs:[ref], steps:[{action:'Read the synthetic log', output:'Wait time', check:'Read the cited passage.'}]});
  const planned = run('consult', 'plan', '--expected', String(revision), '--file', plan);
  const outcome = input('result', {result:'Three invoices waited two days.', check_result:'Count and wait time match the log.', workspace_refs:[ref]});
  const recorded = run('consult', 'record', '--expected', String(planned.revision), '--file', outcome);
  const citation = run('data', 'read', '--file', locator);
  const revisions = history(project);
  assert.deepEqual(revisions.map(row => row.revision), [1, 2]);
  assert.equal(ke('backup', '--offline', backup).status, 'backed-up');
  assert.equal(statSync(backup).mode & 0o077, 0);

  // Simulate a failed upgrade without deleting the changed home.
  const changed = join(root, 'failed-upgrade');
  writeFileSync(original, 'An upgrade left unexpected content.');
  reject(['restore', '--offline', backup], /destination already exists/);
  renameSync(home, changed);
  assert.equal(ke('restore', '--offline', backup).status, 'restored');
  assert.equal(readFileSync(original, 'utf8'), originalText);
  assert.equal(readFileSync(join(changed, 'projects', project.id, 'documents', 'invoice-log.md'), 'utf8'), 'An upgrade left unexpected content.');
  assert.deepEqual(history(project), revisions);
  assert.deepEqual(ke('user-model', 'history'), receipts);
  const reviewed = run('consult', 'next');
  assert.equal(reviewed.action, 'review-results');
  assert.equal(reviewed.revision, recorded.revision);
  assert.deepEqual(reviewed.approach, recorded.approach);
  assert.equal(reviewed.user_model.entries[0].key, 'summary-format');
  assert.deepEqual(run('data', 'read', '--file', locator), citation);
  assert.equal(readFileSync(fileURLToPath(citation.evidence.locator.uri), 'utf8'), originalText);
  assert.equal(ke('run', other.id, 'data', 'search', 'seven').matches.length, 1);
});

test('recovery refuses unsafe input, overwrites, relocation, and damaged backups', t => {
  const {root, home, backup, cliJSON: ke, reject} = setup(t);
  const project = ke('create', 'Backup safety', '--purpose', 'Exercise rejections');
  const notEngine = join(root, 'not-engine');
  mkdirSync(notEngine);
  reject(['backup', '--offline', backup], /Expected a consulting engine home/, {home:notEngine});
  reject(['backup', backup], /Unknown command/);
  reject(['backup', '--offline', backup], /unbound operator/, {env:{KNOWLEDGE_PROJECT:project.id}});
  reject(['backup', '--offline', join(home, 'backup')], /separate trees/);
  mkdirSync(backup);
  reject(['backup', '--offline', backup], /destination already exists/);
  assert.deepEqual(readdirSync(backup), []);
  rmSync(backup, {recursive:true});
  const link = join(home, 'link');
  symlinkSync(project.document_folder, link);
  reject(['backup', '--offline', backup], /owned directories and unlinked regular files/);
  assert.equal(existsSync(backup), false);
  rmSync(link);
  ke('backup', '--offline', backup);
  const wrongHome = join(root, 'wrong-home');
  reject(['restore', '--offline', backup], /original engine home differs/, {home:wrongHome});
  assert.equal(existsSync(wrongHome), false);
  renameSync(home, join(root, 'parked'));
  const manifest = join(backup, 'tree', 'projects', project.id, 'project.json');
  writeFileSync(manifest, 'damaged');
  reject(['restore', '--offline', backup], /inventory or checksum differs/);
  assert.equal(existsSync(home), false);
  assert.equal(readdirSync(root).some(name => name.startsWith('.ke-recovery-')), false);
});

test('restore rejects an internally damaged ledger even when the backup checksum matches', t => {
  const {root, home, backup, cliJSON: ke, reject} = setup(t);
  const project = ke('create', 'Corrupt database', '--purpose', 'Exercise the database check');
  writeFileSync(join(project.root, 'ledger.sqlite'), 'This file is not a SQLite database.');
  ke('backup', '--offline', backup);
  renameSync(home, join(root, 'parked'));
  reject(['restore', '--offline', backup], /not a database|integrity check/i);
  assert.equal(existsSync(home), false);
  assert.equal(readdirSync(root).some(name => name.startsWith('.ke-recovery-')), false);
});

test('publishing cannot replace a destination directory created after the preflight check', t => {
  const {root} = setup(t);
  const {renameNew} = createRequire(import.meta.url)('./build/Release/ke_fsync.node');
  const stage = join(root, 'staged'), dest = join(root, 'destination');
  mkdirSync(stage);
  writeFileSync(join(stage, 'copy'), 'pending publication');
  mkdirSync(dest);
  const destinationInode = statSync(dest, {bigint:true}).ino;
  assert.throws(() => renameNew(stage, dest), {code:'RENAME_NEW_FAILED'});
  assert.equal(statSync(dest, {bigint:true}).ino, destinationInode);
  assert.deepEqual(readdirSync(dest), []);
  assert.deepEqual(readdirSync(stage), ['copy']);
});
