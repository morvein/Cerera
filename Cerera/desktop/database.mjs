import { DatabaseSync } from 'node:sqlite';

const registryMigrations = [
  `CREATE TABLE accounts (
    id TEXT PRIMARY KEY, username TEXT NOT NULL, username_key TEXT NOT NULL UNIQUE,
    salt BLOB NOT NULL, wrapped_key BLOB NOT NULL, created_at TEXT NOT NULL
  ) STRICT;
  CREATE TABLE remembered_session (slot INTEGER PRIMARY KEY CHECK (slot = 1), token BLOB NOT NULL) STRICT;`,
];

const vaultMigrations = [
  `CREATE TABLE investigations (id TEXT PRIMARY KEY, payload BLOB NOT NULL) STRICT;
  CREATE TABLE activity (
    seq INTEGER PRIMARY KEY, case_id TEXT NOT NULL REFERENCES investigations(id), payload BLOB NOT NULL
  ) STRICT;
  CREATE INDEX activity_by_case ON activity(case_id, seq DESC);
  CREATE TABLE settings (id TEXT PRIMARY KEY, payload BLOB NOT NULL) STRICT;`,
  `CREATE TABLE graphs (
    id TEXT PRIMARY KEY, case_id TEXT NOT NULL REFERENCES investigations(id),
    revision INTEGER NOT NULL, summary BLOB NOT NULL, snapshot BLOB NOT NULL
  ) STRICT;
  CREATE INDEX graphs_by_case ON graphs(case_id);`,
  `CREATE TABLE board_assets (
    case_id TEXT NOT NULL REFERENCES investigations(id), id TEXT NOT NULL,
    metadata BLOB NOT NULL, data BLOB NOT NULL, PRIMARY KEY (case_id, id)
  ) STRICT;`,
  `CREATE TABLE workspace_records (
    id TEXT PRIMARY KEY, case_id TEXT REFERENCES investigations(id),
    kind TEXT NOT NULL, payload BLOB NOT NULL
  ) STRICT;
  CREATE INDEX workspace_records_scope ON workspace_records(case_id, kind);`,
  `ALTER TABLE workspace_records ADD COLUMN summary BLOB;`,
];

export function transaction(db, write) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = write();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

function migrate(path, migrations) {
  const db = new DatabaseSync(path);
  try {
    db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 4000; PRAGMA synchronous = FULL');
    const current = db.prepare('PRAGMA user_version').get().user_version;
    if (current > migrations.length) throw new Error('This database requires a newer version of Cerera.');
    for (let index = current; index < migrations.length; index += 1) {
      transaction(db, () => {
        db.exec(migrations[index]);
        db.exec(`PRAGMA user_version = ${index + 1}`);
      });
    }
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

export const openRegistry = (path) => migrate(path, registryMigrations);
export const openVault = (path) => migrate(path, vaultMigrations);
