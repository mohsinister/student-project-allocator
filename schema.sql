CREATE TABLE IF NOT EXISTS projects (
  id INTEGER PRIMARY KEY,
  title TEXT NOT NULL UNIQUE,
  category TEXT NOT NULL,
  brief TEXT NOT NULL,
  assigned INTEGER NOT NULL DEFAULT 0 CHECK (assigned IN (0,1)),
  available INTEGER NOT NULL DEFAULT 1 CHECK (available IN (0,1))
);

CREATE TABLE IF NOT EXISTS assignments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  class_name TEXT NOT NULL,
  section TEXT NOT NULL,
  student1_name TEXT NOT NULL,
  student1_enrollment TEXT NOT NULL,
  student2_name TEXT NOT NULL,
  student2_enrollment TEXT NOT NULL,
  pair_key TEXT NOT NULL UNIQUE,
  project_id INTEGER NOT NULL UNIQUE REFERENCES projects(id),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);

CREATE INDEX IF NOT EXISTS idx_assignments_created ON assignments(created_at);
