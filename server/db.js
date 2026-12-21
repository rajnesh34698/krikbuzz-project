import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

export function openDatabase(filename) {
  if (filename !== ':memory:') mkdirSync(dirname(resolve(filename)), { recursive: true });
  const db = new DatabaseSync(filename);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
      password_hash TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('fan','admin')), created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS matches (id TEXT PRIMARY KEY, state TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS balls (
      match_id TEXT NOT NULL REFERENCES matches(id), seq INTEGER NOT NULL,
      game INTEGER NOT NULL, innings INTEGER NOT NULL, over_no INTEGER NOT NULL,
      data TEXT NOT NULL, commentary TEXT, commentary_source TEXT, created_at INTEGER NOT NULL,
      PRIMARY KEY(match_id, seq)
    );
    CREATE INDEX IF NOT EXISTS balls_innings ON balls(match_id, game, innings, seq);
    CREATE TABLE IF NOT EXISTS predictions (
      id TEXT PRIMARY KEY, match_id TEXT NOT NULL REFERENCES matches(id), user_id TEXT NOT NULL REFERENCES users(id),
      game INTEGER NOT NULL, innings INTEGER NOT NULL, over_no INTEGER NOT NULL,
      bucket TEXT NOT NULL, points INTEGER, actual_bucket TEXT, created_at INTEGER NOT NULL,
      UNIQUE(match_id, user_id, game, innings, over_no)
    );
    CREATE INDEX IF NOT EXISTS predictions_over ON predictions(match_id, game, innings, over_no);
    CREATE TABLE IF NOT EXISTS chat (
      id TEXT PRIMARY KEY, match_id TEXT NOT NULL REFERENCES matches(id), user_id TEXT NOT NULL REFERENCES users(id),
      text TEXT NOT NULL, moderation_source TEXT NOT NULL, created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS chat_match ON chat(match_id, created_at);
    CREATE TABLE IF NOT EXISTS summaries (
      match_id TEXT NOT NULL, game INTEGER NOT NULL, innings INTEGER NOT NULL,
      data TEXT NOT NULL, PRIMARY KEY(match_id, game, innings)
    );
    CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  `);
  return db;
}

export function transaction(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try { const result = fn(); db.exec('COMMIT'); return result; }
  catch (error) { db.exec('ROLLBACK'); throw error; }
}

export function readBalls(db, matchId, since) {
  return db.prepare('SELECT data, commentary, commentary_source FROM balls WHERE match_id = ? AND seq > ? ORDER BY seq').all(matchId, since)
    .map(row => ({ ...JSON.parse(row.data), commentary: row.commentary, commentarySource: row.commentary_source }));
}
