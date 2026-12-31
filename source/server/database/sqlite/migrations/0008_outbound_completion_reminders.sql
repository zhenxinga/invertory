ALTER TABLE local_user ADD COLUMN email TEXT;

CREATE TABLE outbound_completion_reminder (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL,
  reminder_date TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('sending', 'sent', 'failed')),
  error TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(user_id, reminder_date)
);
