import fs from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { config } from '../config.js';
import { closeDb, connectDatabase } from './database.js';

const TABLES = [
  'users',
  'newsletter_subscribers',
  'auth_sessions',
  'password_resets',
  'email_verifications',
  'oauth_exchanges',
  'organizations',
  'memberships',
  'invitations',
  'projects',
  'websites',
  'api_keys',
  'recordings',
  'recording_batches',
  'recording_events',
  'error_events',
  'bug_reports',
  'attachments',
  'comments',
  'audit_logs',
  'ingestion_jobs',
] as const;

async function migrate() {
  if (!config.mongodbUri) {
    throw new Error('Set MONGODB_URI before running SQLite -> MongoDB migration.');
  }
  if (!fs.existsSync(config.sqlitePath)) {
    throw new Error(`SQLite file not found at ${config.sqlitePath}`);
  }

  const sqlite = new DatabaseSync(config.sqlitePath);
  const mongo = await connectDatabase(config.mongodbUri);

  for (const table of TABLES) {
    const exists = sqlite
      .prepare(`SELECT name FROM sqlite_master WHERE type='table' AND name=?`)
      .get(table) as { name?: string } | undefined;
    if (!exists) continue;

    const rows = sqlite.prepare(`SELECT * FROM ${table}`).all() as Array<Record<string, unknown>>;
    if (rows.length === 0) {
      console.log(`${table}: 0 rows (skipped)`);
      continue;
    }

    let migrated = 0;
    for (const row of rows) {
      const doc = { ...row };
      if (table === 'users' && doc.google_sub === null) {
        delete doc.google_sub;
      }
      const key = doc.id ? { id: doc.id } : doc.email ? { email: doc.email } : doc;
      await mongo.collection(table).updateOne(key, { $setOnInsert: doc }, { upsert: true });
      migrated++;
    }
    console.log(`${table}: migrated ${migrated} rows`);
  }

  sqlite.close();
  await closeDb();
  console.log('SQLite -> MongoDB migration complete.');
}

migrate().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
