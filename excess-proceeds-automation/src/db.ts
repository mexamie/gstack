import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

export const SCHEMA = `
CREATE TABLE IF NOT EXISTS counties (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  state TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('tax','mortgage')),
  sale_date TEXT,
  claim_deadline_days INTEGER NOT NULL DEFAULT 365,
  notes TEXT,
  UNIQUE (name, state)
);

CREATE TABLE IF NOT EXISTS leads (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  county_id INTEGER NOT NULL REFERENCES counties(id),
  owner_name TEXT NOT NULL,
  property_address TEXT NOT NULL,
  parcel_id TEXT,
  sale_date TEXT,
  surplus_amount REAL NOT NULL DEFAULT 0,
  claim_deadline TEXT,
  stage TEXT NOT NULL DEFAULT 'new',
  dead_reason TEXT,
  opt_out INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (county_id, owner_name, property_address)
);

CREATE TABLE IF NOT EXISTS contacts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  lead_id INTEGER NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  value TEXT NOT NULL,
  confidence REAL NOT NULL DEFAULT 0,
  source TEXT NOT NULL DEFAULT 'unknown',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS touches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  lead_id INTEGER NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  step_no INTEGER NOT NULL,
  week INTEGER NOT NULL,
  channel TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'scheduled',
  scheduled_for TEXT NOT NULL,
  sent_at TEXT,
  detail TEXT
);

CREATE TABLE IF NOT EXISTS documents (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  lead_id INTEGER NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'sent',
  provider_ref TEXT,
  sent_at TEXT NOT NULL DEFAULT (datetime('now')),
  signed_at TEXT
);

CREATE TABLE IF NOT EXISTS claims (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  lead_id INTEGER NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
  attorney TEXT NOT NULL,
  filed_at TEXT NOT NULL DEFAULT (datetime('now')),
  expected_payout_date TEXT,
  surplus_amount REAL NOT NULL DEFAULT 0,
  fee_pct REAL NOT NULL DEFAULT 0,
  fee_amount REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'filed',
  paid_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_leads_stage ON leads(stage);
CREATE INDEX IF NOT EXISTS idx_leads_deadline ON leads(claim_deadline);
CREATE INDEX IF NOT EXISTS idx_touches_due ON touches(status, scheduled_for);
CREATE INDEX IF NOT EXISTS idx_contacts_lead ON contacts(lead_id);
`;

/** Create (or open) a database and apply the schema. Pass ":memory:" for tests. */
export function createDb(path = "data/excess.sqlite"): Database {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new Database(path, { create: true });
  db.run("PRAGMA journal_mode = WAL;");
  db.run("PRAGMA foreign_keys = ON;");
  db.run(SCHEMA);
  return db;
}

export type DB = Database;
