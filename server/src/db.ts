import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export type Db = DatabaseSync;

// Every tenant-owned table carries clinic_id and every query in app.ts is scoped by it.
const MIGRATIONS: string[] = [`
CREATE TABLE clinics (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, slug TEXT NOT NULL UNIQUE,
  city TEXT NOT NULL DEFAULT '', currency TEXT NOT NULL DEFAULT 'ILS',
  phone TEXT NOT NULL DEFAULT '', address TEXT NOT NULL DEFAULT '',
  boarding_capacity INTEGER NOT NULL DEFAULT 10,
  boarding_small_minor INTEGER NOT NULL DEFAULT 4000,
  boarding_medium_minor INTEGER NOT NULL DEFAULT 6000,
  boarding_large_minor INTEGER NOT NULL DEFAULT 8000,
  vaccine_reminder_days INTEGER NOT NULL DEFAULT 30,
  deworm_interval_days INTEGER NOT NULL DEFAULT 90,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE users (
  id INTEGER PRIMARY KEY AUTOINCREMENT, clinic_id INTEGER NOT NULL REFERENCES clinics(id),
  name TEXT NOT NULL, email TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'owner', created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE owners (
  id INTEGER PRIMARY KEY AUTOINCREMENT, clinic_id INTEGER NOT NULL REFERENCES clinics(id),
  name TEXT NOT NULL, phone TEXT NOT NULL, email TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '',
  search_key TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (clinic_id, phone)
);
CREATE TABLE pets (
  id INTEGER PRIMARY KEY AUTOINCREMENT, clinic_id INTEGER NOT NULL REFERENCES clinics(id),
  owner_id INTEGER NOT NULL REFERENCES owners(id),
  name TEXT NOT NULL, code TEXT NOT NULL, species TEXT NOT NULL DEFAULT 'dog',
  breed TEXT NOT NULL DEFAULT '', sex TEXT NOT NULL DEFAULT '',
  birth_date TEXT, weight_kg REAL, allergies TEXT NOT NULL DEFAULT '',
  neutered INTEGER NOT NULL DEFAULT 0, notes TEXT NOT NULL DEFAULT '',
  search_key TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (clinic_id, code)
);
CREATE TABLE visits (
  id INTEGER PRIMARY KEY AUTOINCREMENT, clinic_id INTEGER NOT NULL REFERENCES clinics(id),
  pet_id INTEGER NOT NULL REFERENCES pets(id), owner_id INTEGER NOT NULL REFERENCES owners(id),
  visit_date TEXT NOT NULL, vet_name TEXT NOT NULL DEFAULT '', reason TEXT NOT NULL DEFAULT '',
  subjective TEXT NOT NULL DEFAULT '', objective TEXT NOT NULL DEFAULT '',
  assessment TEXT NOT NULL DEFAULT '', plan TEXT NOT NULL DEFAULT '',
  weight_kg REAL, temp_c REAL, fee_minor INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'done', created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE prescriptions (
  id INTEGER PRIMARY KEY AUTOINCREMENT, clinic_id INTEGER NOT NULL REFERENCES clinics(id),
  visit_id INTEGER NOT NULL REFERENCES visits(id), pet_id INTEGER NOT NULL REFERENCES pets(id),
  drug_key TEXT NOT NULL, drug_name TEXT NOT NULL, dose_mg REAL NOT NULL,
  mg_per_kg REAL NOT NULL, frequency TEXT NOT NULL DEFAULT '',
  duration_days INTEGER NOT NULL DEFAULT 0, route TEXT NOT NULL DEFAULT '',
  instructions TEXT NOT NULL DEFAULT '', price_minor INTEGER NOT NULL DEFAULT 0,
  vet_verified INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE vaccinations (
  id INTEGER PRIMARY KEY AUTOINCREMENT, clinic_id INTEGER NOT NULL REFERENCES clinics(id),
  pet_id INTEGER NOT NULL REFERENCES pets(id),
  vaccine_key TEXT NOT NULL, vaccine_name TEXT NOT NULL,
  given_date TEXT NOT NULL, next_due_date TEXT,
  batch TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '',
  price_minor INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE dewormings (
  id INTEGER PRIMARY KEY AUTOINCREMENT, clinic_id INTEGER NOT NULL REFERENCES clinics(id),
  pet_id INTEGER NOT NULL REFERENCES pets(id),
  given_date TEXT NOT NULL, next_due_date TEXT,
  product TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE boarding (
  id INTEGER PRIMARY KEY AUTOINCREMENT, clinic_id INTEGER NOT NULL REFERENCES clinics(id),
  pet_id INTEGER NOT NULL REFERENCES pets(id), owner_id INTEGER NOT NULL REFERENCES owners(id),
  check_in TEXT NOT NULL, check_out TEXT NOT NULL, size TEXT NOT NULL DEFAULT 'medium',
  nights INTEGER NOT NULL DEFAULT 1, nightly_minor INTEGER NOT NULL DEFAULT 0,
  extras_json TEXT NOT NULL DEFAULT '[]', extras_minor INTEGER NOT NULL DEFAULT 0,
  total_minor INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'booked',
  feeding_notes TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE inventory (
  id INTEGER PRIMARY KEY AUTOINCREMENT, clinic_id INTEGER NOT NULL REFERENCES clinics(id),
  name TEXT NOT NULL, category TEXT NOT NULL DEFAULT 'med',
  unit TEXT NOT NULL DEFAULT 'حبة', stock_qty REAL NOT NULL DEFAULT 0,
  reorder_level REAL NOT NULL DEFAULT 5, price_minor INTEGER NOT NULL DEFAULT 0,
  expiry_date TEXT, active INTEGER NOT NULL DEFAULT 1,
  search_key TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT, clinic_id INTEGER NOT NULL REFERENCES clinics(id),
  channel TEXT NOT NULL DEFAULT 'log', recipient TEXT NOT NULL DEFAULT '',
  template TEXT NOT NULL DEFAULT '', body TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'logged', created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT, clinic_id INTEGER NOT NULL, user_id INTEGER,
  action TEXT NOT NULL, entity TEXT NOT NULL DEFAULT '', entity_id INTEGER,
  detail TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_owners_clinic ON owners(clinic_id);
CREATE INDEX idx_pets_clinic ON pets(clinic_id, owner_id);
CREATE INDEX idx_visits_clinic ON visits(clinic_id, pet_id, visit_date);
CREATE INDEX idx_vaccinations_clinic ON vaccinations(clinic_id, pet_id, vaccine_key);
CREATE INDEX idx_boarding_clinic ON boarding(clinic_id, check_in, check_out, status);
CREATE INDEX idx_inventory_clinic ON inventory(clinic_id, active);
`];

export function openDb(path: string): Db {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  db.exec("CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL DEFAULT (datetime('now')))");
  const row = db.prepare('SELECT COALESCE(MAX(version),0) AS v FROM schema_migrations').get() as { v: number };
  MIGRATIONS.forEach((sql, i) => {
    const version = i + 1;
    if (version > row.v) {
      db.exec('BEGIN');
      try { db.exec(sql); db.prepare('INSERT INTO schema_migrations(version) VALUES (?)').run(version); db.exec('COMMIT'); }
      catch (e) { db.exec('ROLLBACK'); throw e; }
    }
  });
  return db;
}
