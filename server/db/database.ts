import { createClient, type Client } from '@libsql/client';
import type { AppConfig } from '../config';

const SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS schema_migrations (
    version INTEGER PRIMARY KEY,
    applied_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    username TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    must_change_password INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    expires_at TEXT NOT NULL,
    revoked_at TEXT,
    created_at TEXT NOT NULL
  )`,
  'CREATE INDEX IF NOT EXISTS idx_sessions_token_hash ON sessions(token_hash)',
  'CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id)',
  `CREATE TABLE IF NOT EXISTS login_limits (
    scope_key TEXT PRIMARY KEY,
    failed_count INTEGER NOT NULL,
    window_start TEXT NOT NULL,
    locked_until TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS worlds (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    seed TEXT NOT NULL,
    generator_version TEXT NOT NULL,
    resource_layout_json TEXT NOT NULL,
    layout_hash TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS saves (
    id TEXT PRIMARY KEY,
    world_id TEXT NOT NULL UNIQUE REFERENCES worlds(id) ON DELETE CASCADE,
    revision INTEGER NOT NULL DEFAULT 0,
    snapshot_key TEXT,
    sha256 TEXT,
    size_bytes INTEGER,
    schema_version INTEGER NOT NULL,
    last_saved_at TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS save_revisions (
    id TEXT PRIMARY KEY,
    save_id TEXT NOT NULL REFERENCES saves(id) ON DELETE CASCADE,
    revision INTEGER NOT NULL,
    request_id TEXT NOT NULL UNIQUE,
    request_hash TEXT NOT NULL,
    object_key TEXT NOT NULL UNIQUE,
    sha256 TEXT NOT NULL,
    size_bytes INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    UNIQUE(save_id, revision)
  )`,
  'CREATE INDEX IF NOT EXISTS idx_save_revisions_save_id ON save_revisions(save_id, revision)',
];

export async function migrateDatabase(client: Client): Promise<void> {
  for (const sql of SCHEMA_STATEMENTS) {
    await client.execute(sql);
  }
  await client.execute({
    sql: 'INSERT OR IGNORE INTO schema_migrations (version, applied_at) VALUES (?, ?)',
    args: [1, new Date().toISOString()],
  });
}

export async function createDatabase(config: Pick<AppConfig, 'dbUrl' | 'dbAuthToken'>): Promise<Client> {
  const client = createClient({
    url: config.dbUrl,
    authToken: config.dbAuthToken,
  });
  await migrateDatabase(client);
  return client;
}
