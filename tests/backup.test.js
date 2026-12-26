import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openDatabase } from '../server/db.js';
import { backupDatabase } from '../scripts/backup.js';

test('online backup captures committed WAL data and leaves the active source writable', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'krikbuzz-backup-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const source = join(directory, 'source.sqlite'); const destination = join(directory, 'copy.sqlite');
  const db = openDatabase(source);
  try {
    db.exec("INSERT INTO settings VALUES ('before', 'committed')");
    assert.equal((await backupDatabase(source, destination)).integrity, 'ok');
    db.exec("INSERT INTO settings VALUES ('after', 'still writable')");
    const copy = new DatabaseSync(destination, { readOnly: true });
    try {
      assert.equal(copy.prepare("SELECT value FROM settings WHERE key='before'").get().value, 'committed');
      assert.equal(copy.prepare("SELECT value FROM settings WHERE key='after'").get(), undefined);
      assert.equal(copy.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
    } finally { copy.close(); }
    const before = readFileSync(destination);
    await assert.rejects(backupDatabase(source, destination), { code: 'EEXIST' });
    assert.deepEqual(readFileSync(destination), before);
    await assert.rejects(backupDatabase(source, source), /differ/);
  } finally { db.close(); }
});

test('backup rejects missing and invalid sources without leaving a misleading backup', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'krikbuzz-backup-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const source = join(directory, 'source.sqlite'); const destination = join(directory, 'copy.sqlite');
  await assert.rejects(backupDatabase(source, destination), /does not exist/);
  writeFileSync(source, 'not a database');
  await assert.rejects(backupDatabase(source, destination));
  assert.throws(() => readFileSync(destination), { code: 'ENOENT' });
  assert.equal(readFileSync(source, 'utf8'), 'not a database');
});
