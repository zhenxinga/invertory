PRAGMA foreign_keys = ON;

CREATE TABLE product (
  id TEXT PRIMARY KEY NOT NULL,
  asset_ledger TEXT CHECK (asset_ledger IS NULL OR json_valid(asset_ledger)),
  name TEXT NOT NULL,
  code TEXT NOT NULL,
  cost_price REAL DEFAULT 0,
  current_stock INTEGER DEFAULT 0 CHECK (current_stock IS NULL OR current_stock >= 0),
  safety_stock INTEGER DEFAULT 0,
  image_attachment TEXT CHECK (image_attachment IS NULL OR json_valid(image_attachment)),
  category TEXT,
  sellable_days REAL,
  sellable_status TEXT,
  _created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  _created_by TEXT,
  _updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  _updated_by TEXT
);
CREATE UNIQUE INDEX idx_product_code_unique ON product(code);
CREATE INDEX idx_product_name ON product(name);

CREATE TABLE warehouse (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  code TEXT NOT NULL,
  address TEXT,
  manager TEXT,
  phone TEXT,
  remark TEXT,
  is_default INTEGER DEFAULT 0 CHECK (is_default IS NULL OR is_default IN (0, 1)),
  _created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  _created_by TEXT,
  _updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  _updated_by TEXT
);
CREATE UNIQUE INDEX idx_warehouse_code_unique ON warehouse(code);
CREATE INDEX idx_warehouse_name ON warehouse(name);

CREATE TABLE inbound_record (
  id TEXT PRIMARY KEY NOT NULL,
  product_id TEXT NOT NULL,
  quantity INTEGER NOT NULL DEFAULT 0,
  operator TEXT NOT NULL,
  attachments TEXT CHECK (attachments IS NULL OR json_valid(attachments)),
  warehouse TEXT,
  remark TEXT,
  order_no TEXT,
  items TEXT DEFAULT '[]' CHECK (items IS NULL OR json_valid(items)),
  in_type TEXT DEFAULT 'tear_order',
  _created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  _created_by TEXT,
  _updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  _updated_by TEXT
);
CREATE INDEX idx_inbound_product_id ON inbound_record(product_id);
CREATE INDEX idx_inbound_order_no ON inbound_record(order_no);
CREATE INDEX idx_inbound_in_type ON inbound_record(in_type);

CREATE TABLE outbound_record (
  id TEXT PRIMARY KEY NOT NULL,
  product_id TEXT NOT NULL,
  quantity INTEGER NOT NULL DEFAULT 0,
  operator TEXT NOT NULL,
  attachments TEXT CHECK (attachments IS NULL OR json_valid(attachments)),
  warehouse TEXT,
  remark TEXT,
  order_no TEXT,
  items TEXT DEFAULT '[]' CHECK (items IS NULL OR json_valid(items)),
  outbound_type TEXT DEFAULT 'requisition',
  out_type TEXT DEFAULT 'requisition',
  source_warehouse TEXT,
  _created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  _created_by TEXT,
  _updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  _updated_by TEXT
);
CREATE INDEX idx_outbound_product_id ON outbound_record(product_id);
CREATE INDEX idx_outbound_order_no ON outbound_record(order_no);
CREATE INDEX idx_outbound_out_type ON outbound_record(out_type);
CREATE INDEX idx_outbound_source_warehouse ON outbound_record(source_warehouse);
CREATE INDEX idx_outbound_type ON outbound_record(outbound_type);
