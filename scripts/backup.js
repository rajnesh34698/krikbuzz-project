import { DatabaseSync, backup } from 'node:sqlite';
import { closeSync, existsSync, mkdirSync, openSync, unlinkSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export async function backupDatabase(source, destination) {
  const input = resolve(source); const output = resolve(destination);
  if (!existsSync(input)) throw new Error('Source database does not exist.');
  if (input === output) throw new Error('Backup destination must differ from the source.');
  mkdirSync(dirname(output), { recursive: true });
  // Exclusively reserve the destination; never replace an existing backup or database.
  closeSync(openSync(output, 'wx', 0o600));
  let db; let copy;
  try {
    db = new DatabaseSync(input, { readOnly: true });
    db.exec('PRAGMA busy_timeout=5000');
    await backup(db, output);
    copy = new DatabaseSync(output, { readOnly: true });
    const integrity = copy.prepare('PRAGMA integrity_check').all();
    if (integrity.length !== 1 || integrity[0].integrity_check !== 'ok' || copy.prepare('PRAGMA foreign_key_check').all().length) {
      throw new Error('Backup failed SQLite integrity verification.');
    }
    return { destination: output, integrity: 'ok' };
  } catch (error) {
    copy?.close(); copy = null;
    unlinkSync(output);
    throw error;
  } finally { copy?.close(); db?.close(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await import('dotenv/config');
  const destination = process.argv[2] || `backups/krikbuzz-${new Date().toISOString().replace(/[:.]/g, '-')}.sqlite`;
  try { console.log(JSON.stringify(await backupDatabase(process.env.DATABASE_PATH || 'data/krikbuzz.sqlite', destination), null, 2)); }
  catch (error) { console.error(error.code === 'EEXIST' ? 'Backup destination already exists. Choose a new filename.' : error.message); process.exitCode = 1; }
}
