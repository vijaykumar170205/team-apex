// SQLite database setup. "node:sqlite" ships with Node 22 - nothing to install.
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { hashPassword } from './auth.js';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  username      TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL DEFAULT 'officer',
  created_at    TEXT NOT NULL
);

-- One row per measurement sent by the floating device.
CREATE TABLE IF NOT EXISTS readings (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at    TEXT NOT NULL,                 -- ISO time (UTC)
  ph            REAL NOT NULL,
  turbidity     REAL NOT NULL,                 -- NTU
  temperature   REAL NOT NULL,                 -- degrees C
  floating      INTEGER NOT NULL DEFAULT 1,    -- floating switch: 1 = upright & floating
  pitch         REAL,                          -- optional tilt angles
  roll          REAL,
  online        INTEGER NOT NULL DEFAULT 1,
  rssi          INTEGER,                       -- signal strength in dBm
  source        TEXT NOT NULL DEFAULT 'device',-- 'device' or 'simulator'
  alert_summary TEXT NOT NULL DEFAULT 'None (Normal)'
);
CREATE INDEX IF NOT EXISTS idx_readings_created ON readings(created_at);

-- An alert is opened when a limit is crossed and resolved when values return to normal.
CREATE TABLE IF NOT EXISTS alerts (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  code            TEXT NOT NULL,               -- e.g. ALT-PH-LOW
  category        TEXT NOT NULL,
  message         TEXT NOT NULL,
  severity        TEXT NOT NULL,
  value           REAL,
  status          TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'resolved')),
  acknowledged    INTEGER NOT NULL DEFAULT 0,
  acknowledged_by TEXT,
  acknowledged_at TEXT,
  created_at      TEXT NOT NULL,
  resolved_at     TEXT
);
CREATE INDEX IF NOT EXISTS idx_alerts_status ON alerts(status, code);

CREATE TABLE IF NOT EXISTS thresholds (
  key   TEXT PRIMARY KEY,
  value REAL NOT NULL
);
`;

export const DEFAULT_THRESHOLDS = {
  ph_min: 6.5,
  ph_max: 8.5,
  turbidity_max: 10, // NTU
  temp_max: 30, // degrees C
};

export function openDatabase(config) {
  if (config.dbPath !== ':memory:') mkdirSync(path.dirname(config.dbPath), { recursive: true });
  const db = new DatabaseSync(config.dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec(SCHEMA);

  const insertThreshold = db.prepare('INSERT OR IGNORE INTO thresholds (key, value) VALUES (?, ?)');
  for (const [key, value] of Object.entries(DEFAULT_THRESHOLDS)) insertThreshold.run(key, value);

  const { total } = db.prepare('SELECT COUNT(*) AS total FROM users').get();
  if (total === 0) createUser(db, config.seedUsername, config.seedPassword, 'admin');

  return db;
}

export function createUser(db, username, password, role = 'officer') {
  db.prepare('INSERT INTO users (username, password_hash, role, created_at) VALUES (?, ?, ?, ?)').run(
    username,
    hashPassword(password),
    role,
    new Date().toISOString(),
  );
}

// Run several statements as one all-or-nothing unit.
export function transaction(db, work) {
  db.exec('BEGIN');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function getThresholds(db) {
  const result = { ...DEFAULT_THRESHOLDS };
  for (const row of db.prepare('SELECT key, value FROM thresholds').all()) result[row.key] = row.value;
  return result;
}
