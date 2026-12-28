import * as schema from './server/database/schema';
import { getTableConfig, PgDialect, PgTable } from 'drizzle-orm/pg-core';
import { is, SQL } from 'drizzle-orm';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';

const directory = resolve(__dirname, '../../mock-data');
const quote = (s: string) => '"' + s.replaceAll('"','""') + '"';
const literal = (s: string) => "'" + s.replaceAll("'", "''") + "'";
function defaultValue(c) {
  const v = c.default;
  if (is(v, SQL)) return new PgDialect().sqlToQuery(v).sql;
  if (c.getSQLType().endsWith('[]')) return 'ARRAY[' + v.map(literal).join(',') + ']';
  if (typeof v === 'object') return literal(JSON.stringify(v));
  return literal(String(v));
}
export async function initialize(db) {
  await db.begin(async tx => {
    await tx`select pg_advisory_xact_lock(7231008)`;
    if ((await tx`select to_regclass('demo_seed_complete') as marker`)[0].marker) {
      // Schema additions must also be installed for an existing local database.
      await tx.unsafe(`CREATE TABLE IF NOT EXISTS stocktake_order (id uuid PRIMARY KEY, order_no varchar(32) NOT NULL, warehouse varchar(255), status varchar(32) NOT NULL DEFAULT 'draft', remark text, _created_by user_profile, operator_id varchar(255), reviewer_id varchar(255), reviewed_by user_profile, reviewed_at timestamptz, submitted_at timestamptz, approved_at timestamptz, _created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP, _updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP)`);
      // Existing demo databases may already have the table from an older seed
      // version. Keep its columns in sync with the stocktake_order schema.
      await tx.unsafe(`ALTER TABLE stocktake_order ADD COLUMN IF NOT EXISTS operator_id varchar(255)`);
      await tx.unsafe(`ALTER TABLE stocktake_order ADD COLUMN IF NOT EXISTS reviewer_id varchar(255)`);
      await tx.unsafe(`ALTER TABLE stocktake_order ADD COLUMN IF NOT EXISTS submitted_at timestamptz`);
      await tx.unsafe(`ALTER TABLE stocktake_order ADD COLUMN IF NOT EXISTS approved_at timestamptz`);
      await tx.unsafe(`CREATE TABLE IF NOT EXISTS stocktake_item (id uuid PRIMARY KEY, stocktake_id uuid NOT NULL, product_id uuid NOT NULL, product_name varchar(255), product_code varchar(255), book_quantity integer NOT NULL, actual_quantity integer, difference_quantity integer, reason text, _created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP, _updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP)`);
      await tx.unsafe(`CREATE TABLE IF NOT EXISTS stock_adjustment (id uuid PRIMARY KEY, stocktake_id uuid NOT NULL, product_id uuid NOT NULL, warehouse varchar(255), before_quantity integer NOT NULL, adjustment_quantity integer NOT NULL, after_quantity integer NOT NULL, reason text, _created_by user_profile, _created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP)`);
      return;
    }
    await tx.unsafe('create type user_profile as (user_id text)');
    await tx.unsafe('create type file_attachment as (bucket_id text,file_path text)');
    for (const table of new Set(Object.values(schema).filter(t => is(t,PgTable)))) {
      const {name,columns} = getTableConfig(table);
      const defs = columns.map(c => [quote(c.name),c.getSQLType(), c.name === 'id' ? 'PRIMARY KEY' : '', c.notNull ? 'NOT NULL' : '',c.default !== undefined ? 'DEFAULT '+defaultValue(c) : ''].join(' '));
      await tx.unsafe('CREATE TABLE '+quote(name)+' ('+defs.join(',')+')');
    }
    await tx.unsafe('ALTER TABLE order_number ADD COLUMN _created_at timestamptz DEFAULT CURRENT_TIMESTAMP');
    for (const file of readdirSync(directory).filter(f=>f.endsWith('.json'))) {
      const table = file.slice(0,-5);
      const rows = JSON.parse(readFileSync(resolve(directory,file),'utf8'));
      for (const row of rows) {
        if(table==='tos_config') {row.enabled=false; for(const key of Object.keys(row)) if(/secret|access_key/i.test(key)) row[key]='';}
        if(table==='notification_settings') {
          row.auto_email_enabled=false;
          row.smtp_config=null;
          row.emailjs_config=null;
          row.feishu_config=null;
        }
        const keys = Object.keys(row);
        await tx.unsafe('INSERT INTO '+quote(table)+' ('+keys.map(quote).join(',')+') VALUES ('+keys.map((_,i)=>'$'+(i+1)).join(',')+')',Object.entries(row).map(([k,v])=>k==="asset_ledger" ? JSON.stringify(v) : v));
      }
    }
    const ddl=readFileSync(resolve(directory,'schema.sql'),'utf8');
    for(const stmt of ddl.match(/^CREATE (?:UNIQUE )?INDEX .*?;/gm) || []) await tx.unsafe(stmt.replaceAll('workspace_aadlfdftbt6gs.', ''));
    await tx.unsafe('create table demo_seed_complete (id integer primary key)');
  });
  await db.begin(async tx => {
    await tx`select pg_advisory_xact_lock(7231008)`;
    if ((await tx`select to_regclass('demo_asset_ledger_v1') as marker`)[0].marker) return;
    await tx`alter table product add column if not exists asset_ledger jsonb`;
    const products = JSON.parse(readFileSync(resolve(directory,'product.json'),'utf8'));
    for (const row of products.filter(p => p.asset_ledger)) {
      await tx`insert into product (id,name,code,category,current_stock,cost_price,asset_ledger,sellable_status)
        values (${row.id},${row.name},${row.code},${row.category},${row.current_stock},${row.cost_price},${tx.json(row.asset_ledger)},${row.sellable_status})
        on conflict (id) do nothing`;
    }
    await tx`create table demo_asset_ledger_v1 (id integer primary key)`;
  });
  await db.begin(async tx => {
    await tx`select pg_advisory_xact_lock(7231008)`;
    const [state] = await tx`select exists(select 1 from pg_constraint where conrelid='product'::regclass and conname='product_nonnegative_stock') as installed`;
    if (!state.installed) {
      await tx`update product set current_stock = 0 where current_stock < 0`;
      await tx`alter table product add constraint product_nonnegative_stock check (current_stock >= 0)`;
    }
  });
  await db.begin(async tx => {
    await tx`select pg_advisory_xact_lock(7231008)`;
    const [state] = await tx`select exists(select 1 from pg_constraint where conrelid='outbound_record'::regclass and conname='outbound_record_allowed_type') as installed`;
    if (state.installed) return;
    await tx`update outbound_record set out_type='requisition' where out_type in ('sales','tear_order') or out_type is null`;
    await tx`update outbound_record set outbound_type=out_type where outbound_type is distinct from out_type`;
    await tx`alter table outbound_record alter column out_type set default 'requisition',
      alter column outbound_type set default 'requisition',
      add constraint outbound_record_allowed_type check (out_type in ('requisition','scrap','inventory_check','transfer') and outbound_type=out_type)`;
  });
}
