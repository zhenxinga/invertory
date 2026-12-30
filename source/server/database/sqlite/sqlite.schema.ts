import type Database from 'better-sqlite3';
import { hostname } from 'node:os';
import { randomUUID } from 'node:crypto';

/** Initialize SQLite sync/audit infrastructure; business tables use versioned SQL migrations. */
const BUSINESS_SQL = `
CREATE TABLE IF NOT EXISTS local_node_identity (
  node_id TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  last_started_at TEXT
);
CREATE TABLE IF NOT EXISTS sync_peers (
  peer_node_id TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  last_seen_at TEXT,
  last_address TEXT,
  trust_status TEXT NOT NULL DEFAULT 'pending',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS local_node_counters (
  node_id TEXT PRIMARY KEY REFERENCES local_node_identity(node_id),
  last_sequence INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS app_schema_migrations (
  migration_id TEXT PRIMARY KEY,
  sha256 TEXT NOT NULL,
  applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS sync_outbox_events (
  event_id TEXT PRIMARY KEY,
  operation_id TEXT NOT NULL,
  origin_node_id TEXT NOT NULL,
  origin_sequence INTEGER NOT NULL,
  event_type TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  schema_version INTEGER NOT NULL DEFAULT 1,
  payload_json TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  UNIQUE(origin_node_id, origin_sequence)
);
CREATE INDEX IF NOT EXISTS idx_sync_outbox_origin_sequence ON sync_outbox_events(origin_node_id, origin_sequence);
CREATE INDEX IF NOT EXISTS idx_sync_outbox_operation ON sync_outbox_events(operation_id);
CREATE TABLE IF NOT EXISTS sync_inbox_events (
  event_id TEXT PRIMARY KEY,
  origin_node_id TEXT NOT NULL,
  origin_sequence INTEGER NOT NULL,
  payload_hash TEXT NOT NULL,
  received_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  applied_at TEXT,
  apply_status TEXT NOT NULL DEFAULT 'received',
  error_message TEXT,
  UNIQUE(origin_node_id, origin_sequence)
);
CREATE TABLE IF NOT EXISTS sync_peer_cursors (
  peer_node_id TEXT NOT NULL,
  origin_node_id TEXT NOT NULL,
  last_contiguous_sequence INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  PRIMARY KEY(peer_node_id, origin_node_id)
);
CREATE TABLE IF NOT EXISTS sync_deleted_records (
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  origin_node_id TEXT NOT NULL,
  origin_sequence INTEGER NOT NULL,
  deleted_at TEXT NOT NULL,
  tombstone_json TEXT NOT NULL,
  PRIMARY KEY(entity_type, entity_id)
);
CREATE TABLE IF NOT EXISTS snapshot_manifest (
  snapshot_id TEXT PRIMARY KEY,
  node_id TEXT NOT NULL,
  snapshot_type TEXT NOT NULL,
  schema_version INTEGER NOT NULL,
  included_events_json TEXT NOT NULL,
  business_sha256 TEXT NOT NULL,
  audit_sha256 TEXT NOT NULL,
  created_at TEXT NOT NULL,
  verified_at TEXT,
  status TEXT NOT NULL DEFAULT 'created'
);
CREATE TABLE IF NOT EXISTS sync_conflicts (
  conflict_id TEXT PRIMARY KEY,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  local_event_id TEXT NOT NULL,
  remote_event_id TEXT NOT NULL,
  conflict_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  resolution_json TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  resolved_at TEXT
);
CREATE TABLE IF NOT EXISTS audit_delivery_outbox (
  audit_id TEXT PRIMARY KEY,
  operation_id TEXT NOT NULL,
  actor_user_id TEXT,
  actor_display TEXT,
  node_id TEXT NOT NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  result TEXT NOT NULL,
  before_json TEXT,
  after_json TEXT,
  reason TEXT,
  occurred_at TEXT NOT NULL,
  delivered_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_audit_delivery_pending ON audit_delivery_outbox(delivered_at, occurred_at);
`;

const AUDIT_SQL = `
CREATE TABLE IF NOT EXISTS audit_events (
  audit_id TEXT PRIMARY KEY,
  operation_id TEXT NOT NULL,
  actor_user_id TEXT,
  actor_display TEXT,
  node_id TEXT NOT NULL,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  result TEXT NOT NULL,
  before_json TEXT,
  after_json TEXT,
  reason TEXT,
  occurred_at TEXT NOT NULL,
  node_sequence INTEGER NOT NULL,
  previous_hash TEXT NOT NULL,
  record_hash TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_events_operation ON audit_events(operation_id);
CREATE INDEX IF NOT EXISTS idx_audit_events_entity ON audit_events(entity_type, entity_id, occurred_at);
CREATE INDEX IF NOT EXISTS idx_audit_events_actor ON audit_events(actor_user_id, occurred_at);
CREATE TABLE IF NOT EXISTS audit_chain_heads (
  node_id TEXT PRIMARY KEY,
  last_audit_id TEXT NOT NULL,
  last_hash TEXT NOT NULL,
  last_sequence INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS audit_archive_manifest (
  archive_id TEXT PRIMARY KEY,
  node_id TEXT NOT NULL,
  first_sequence INTEGER NOT NULL,
  last_sequence INTEGER NOT NULL,
  file_name TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  signature TEXT,
  created_at TEXT NOT NULL
);
`;

export function initializePersistenceSchema(business: Database.Database, audit: Database.Database): void {
  business.exec('BEGIN IMMEDIATE');
  try {
    business.exec(BUSINESS_SQL);
    const existing = business.prepare('SELECT node_id FROM local_node_identity LIMIT 1').get() as { node_id: string } | undefined;
    if (!existing) {
      const nodeId = randomUUID();
      business.prepare('INSERT INTO local_node_identity(node_id, display_name, last_started_at) VALUES (?, ?, ?)').run(nodeId, hostname(), new Date().toISOString());
      business.prepare('INSERT INTO local_node_counters(node_id, last_sequence) VALUES (?, 0)').run(nodeId);
    } else {
      business.prepare('UPDATE local_node_identity SET last_started_at = ? WHERE node_id = ?').run(new Date().toISOString(), existing.node_id);
    }
    business.exec('COMMIT');
  }
  catch (error) { business.exec('ROLLBACK'); throw error; }
  audit.exec('BEGIN IMMEDIATE');
  try { audit.exec(AUDIT_SQL); audit.exec('COMMIT'); }
  catch (error) { audit.exec('ROLLBACK'); throw error; }
}
