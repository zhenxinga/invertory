CREATE TABLE IF NOT EXISTS local_user (
  id TEXT PRIMARY KEY NOT NULL,
  account TEXT NOT NULL,
  display_name TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('role_admin', 'role_operator')),
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
  auth_version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_local_user_account_nocase ON local_user(account COLLATE NOCASE);
CREATE INDEX IF NOT EXISTS idx_local_user_enabled_role ON local_user(enabled, role);
