ALTER TABLE inbound_record ADD COLUMN idempotency_key TEXT;
ALTER TABLE inbound_record ADD COLUMN request_hash TEXT;
CREATE UNIQUE INDEX idx_inbound_idempotency_key ON inbound_record(idempotency_key) WHERE idempotency_key IS NOT NULL;

ALTER TABLE outbound_record ADD COLUMN idempotency_key TEXT;
ALTER TABLE outbound_record ADD COLUMN request_hash TEXT;
CREATE UNIQUE INDEX idx_outbound_idempotency_key ON outbound_record(idempotency_key) WHERE idempotency_key IS NOT NULL;
