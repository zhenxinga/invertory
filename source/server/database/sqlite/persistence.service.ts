import { Inject, Injectable, Logger } from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import Database from 'better-sqlite3';
import { LOCAL_AUDIT_SQLITE_CLIENT, LOCAL_SQLITE_CLIENT } from './tokens';

type OperationAudit = {
  operationId: string;
  actorUserId?: string | null;
  actorDisplay?: string | null;
  nodeId: string;
  action: string;
  entityType: string;
  entityId?: string | null;
  result: 'SUCCESS' | 'REJECTED' | 'FAILED';
  before?: unknown;
  after?: unknown;
  reason?: string | null;
  occurredAt?: string;
};

type SyncEvent = {
  operationId: string;
  nodeId: string;
  eventType: string;
  entityType: string;
  entityId: string;
  schemaVersion?: number;
  payload: unknown;
  occurredAt?: string;
};

/**
 * Persistence primitives for the migration. Existing business services are not
 * wired to this service yet: each write path must call appendOperation() inside
 * the same SQLite transaction as its business mutations.
 */
@Injectable()
export class LocalPersistenceService {
  private readonly logger = new Logger(LocalPersistenceService.name);

  constructor(
    @Inject(LOCAL_SQLITE_CLIENT) private readonly business: Database.Database,
    @Inject(LOCAL_AUDIT_SQLITE_CLIENT) private readonly audit: Database.Database,
  ) {}

  getLocalNodeId(): string {
    const row = this.business.prepare('SELECT node_id FROM local_node_identity LIMIT 1').get() as { node_id: string } | undefined;
    if (!row) throw new Error('Local node identity has not been initialized');
    return row.node_id;
  }

  /** Call only from an active business DB transaction. */
  appendOperation(event: SyncEvent, audit: OperationAudit): { eventId: string; sequence: number; auditId: string } {
    if (!this.business.inTransaction) {
      throw new Error('appendOperation() must run inside the same active business SQLite transaction as the business mutation');
    }
    if (event.nodeId !== audit.nodeId || event.operationId !== audit.operationId) {
      throw new Error('Sync event and audit entry must share nodeId and operationId');
    }
    const next = this.business.prepare(`
      UPDATE local_node_counters SET last_sequence = last_sequence + 1 WHERE node_id = ?
    `).run(event.nodeId);
    if (next.changes !== 1) throw new Error(`Unknown local node: ${event.nodeId}`);
    const row = this.business.prepare('SELECT last_sequence FROM local_node_counters WHERE node_id = ?').get(event.nodeId) as { last_sequence: number };
    const eventId = randomUUID();
    const auditId = randomUUID();
    const occurredAt = event.occurredAt ?? new Date().toISOString();

    this.business.prepare(`INSERT INTO sync_outbox_events
      (event_id, operation_id, origin_node_id, origin_sequence, event_type, entity_type, entity_id, schema_version, payload_json, occurred_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(eventId, event.operationId, event.nodeId, row.last_sequence, event.eventType, event.entityType,
        event.entityId, event.schemaVersion ?? 1, JSON.stringify({
          data: event.payload ?? null,
          audit: { auditId, operationId: audit.operationId, actorUserId: audit.actorUserId ?? null,
            actorDisplay: audit.actorDisplay ?? null, action: audit.action, entityType: audit.entityType,
            entityId: audit.entityId ?? null, result: audit.result, before: audit.before ?? null,
            after: audit.after ?? null, reason: audit.reason ?? null, occurredAt: audit.occurredAt ?? occurredAt },
        }), occurredAt);

    this.business.prepare(`INSERT INTO audit_delivery_outbox
      (audit_id, operation_id, actor_user_id, actor_display, node_id, action, entity_type, entity_id, result, before_json, after_json, reason, occurred_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(auditId, audit.operationId, audit.actorUserId ?? null, audit.actorDisplay ?? null, audit.nodeId,
        audit.action, audit.entityType, audit.entityId ?? null, audit.result,
        audit.before === undefined ? null : JSON.stringify(audit.before),
        audit.after === undefined ? null : JSON.stringify(audit.after), audit.reason ?? null,
        audit.occurredAt ?? occurredAt);

    return { eventId, sequence: row.last_sequence, auditId };
  }

  /**
   * Relay in business insertion order. The audit insert and chain-head update
   * share one audit DB transaction; the business outbox is acknowledged only
   * after that transaction commits. A retry therefore verifies the committed
   * row instead of hashing it again against a newer head.
   */
  deliverPendingAudit(limit = 250): number {
    const pending = this.business.prepare(`SELECT * FROM audit_delivery_outbox
      WHERE delivered_at IS NULL ORDER BY rowid LIMIT ?`).all(limit) as any[];
    let delivered = 0;
    for (const item of pending) {
      this.audit.transaction(() => {
        const existing = this.audit.prepare('SELECT * FROM audit_events WHERE audit_id = ?').get(item.audit_id) as any;
        const head = this.audit.prepare('SELECT last_audit_id, last_hash, last_sequence FROM audit_chain_heads WHERE node_id = ?').get(item.node_id) as any;
        if (existing) {
          const fieldsMatch = existing.operation_id === item.operation_id &&
            existing.actor_user_id === item.actor_user_id && existing.actor_display === item.actor_display &&
            existing.node_id === item.node_id && existing.action === item.action &&
            existing.entity_type === item.entity_type && existing.entity_id === item.entity_id &&
            existing.result === item.result && existing.before_json === item.before_json &&
            existing.after_json === item.after_json && existing.reason === item.reason &&
            existing.occurred_at === item.occurred_at;
          if (!fieldsMatch) throw new Error(`Audit outbox payload does not match persisted audit event ${item.audit_id}`);
          const linked = existing.node_sequence <= (head?.last_sequence ?? 0) &&
            (existing.node_sequence < head?.last_sequence || existing.record_hash === head?.last_hash);
          if (!linked) throw new Error(`Audit chain head is inconsistent for persisted event ${item.audit_id}`);
          return;
        }

        const sequence = (head?.last_sequence ?? 0) + 1;
        const previousHash = head?.last_hash ?? 'GENESIS';
        const canonical = JSON.stringify({
          auditId: item.audit_id, operationId: item.operation_id, actorUserId: item.actor_user_id,
          actorDisplay: item.actor_display, nodeId: item.node_id, action: item.action,
          entityType: item.entity_type, entityId: item.entity_id, result: item.result,
          beforeJson: item.before_json, afterJson: item.after_json, reason: item.reason,
          occurredAt: item.occurred_at, previousHash, sequence,
        });
        const recordHash = createHash('sha256').update(canonical).digest('hex');
        this.audit.prepare(`INSERT INTO audit_events
          (audit_id, operation_id, actor_user_id, actor_display, node_id, action, entity_type, entity_id, result,
           before_json, after_json, reason, occurred_at, node_sequence, previous_hash, record_hash)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
          .run(item.audit_id, item.operation_id, item.actor_user_id, item.actor_display, item.node_id,
            item.action, item.entity_type, item.entity_id, item.result, item.before_json, item.after_json,
            item.reason, item.occurred_at, sequence, previousHash, recordHash);
        this.audit.prepare(`INSERT INTO audit_chain_heads(node_id,last_audit_id,last_hash,last_sequence)
          VALUES(?,?,?,?) ON CONFLICT(node_id) DO UPDATE SET
          last_audit_id=excluded.last_audit_id,last_hash=excluded.last_hash,last_sequence=excluded.last_sequence`)
          .run(item.node_id, item.audit_id, recordHash, sequence);
      })();
      this.business.prepare('UPDATE audit_delivery_outbox SET delivered_at = ? WHERE audit_id = ? AND delivered_at IS NULL')
        .run(new Date().toISOString(), item.audit_id);
      delivered++;
    }
    if (delivered) this.logger.log(`Delivered ${delivered} audit entries`);
    return delivered;
  }
}
