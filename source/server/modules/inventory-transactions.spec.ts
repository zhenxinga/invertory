import Database = require('better-sqlite3');
import { join } from 'node:path';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { initializePersistenceSchema } from '@server/database/sqlite/sqlite.schema';
import { runSqliteMigrations } from '@server/database/sqlite/sqlite.migrations';
import * as sqliteSchema from '@server/database/sqlite/business.schema';
import { alertRecord, inboundRecord, orderNumber, outboundRecord, product, stockAdjustment, stocktakeItem, stocktakeOrder } from '@server/database/sqlite/business.schema';
import { InboundService } from './inbound/inbound.service';
import { OutboundService } from './outbound/outbound.service';
import { StocktakeService } from './stocktake/stocktake.service';
import { OrderNumberService } from './order-number/order-number.service';
import { ProductService } from './product/product.service';

describe('SQLite inventory transaction rules', () => {
  let native: Database.Database;
  let audit: Database.Database;
  let db: ReturnType<typeof drizzle<typeof sqliteSchema>>;
  let inbound: InboundService;
  let outbound: OutboundService;
  let stocktake: StocktakeService;
  let products: ProductService;
  let orderNumbers: OrderNumberService;

  beforeEach(() => {
    native = new Database(':memory:');
    audit = new Database(':memory:');
    native.pragma('foreign_keys = ON');
    const migrationDirectory = join(process.cwd(), 'server', 'database', 'sqlite', 'migrations');
    initializePersistenceSchema(native, audit);
    runSqliteMigrations(native, migrationDirectory);
    db = drizzle(native, { schema: sqliteSchema });
    orderNumbers = new OrderNumberService(db);
    inbound = new InboundService(db, orderNumbers);
    outbound = new OutboundService(db, orderNumbers);
    stocktake = new StocktakeService(db);
    products = new ProductService(db);
  });

  afterEach(() => { native?.close(); audit?.close(); });

  async function addProduct(id: string, currentStock = 10, safetyStock = 0) {
    await db.insert(product).values({ id, name: `Product ${id}`, code: `CODE-${id}`, currentStock, safetyStock }).run();
  }

  async function startPendingReview(productId: string) {
    const created = await stocktake.create({ productIds: [productId] }, 'admin', 'operator', 'reviewer');
    await stocktake.updateItem(created.id, created.items[0].id, { actualQuantity: 7, reason: '实盘差异' });
    await stocktake.submit(created.id);
    await stocktake.confirm(created.id, 'operator');
    return created.id;
  }

  it('reserves order numbers inside the same transaction as inbound and outbound writes', async () => {
    await addProduct('locked');
    const stocktakeId = await stocktake.create({ productIds: ['locked'] }, 'admin', 'operator', 'reviewer').then((row) => row.id);
    const orderCountBefore = db.select().from(orderNumber).all().length;

    await expect(inbound.create({ items: [{ productId: 'locked', quantity: 1 }], operator: 'operator' }, 'operator')).rejects.toThrow('盘点');
    await expect(outbound.create({ items: [{ productId: 'locked', quantity: 1 }], operator: 'operator' }, 'operator')).rejects.toThrow('盘点');

    expect(db.select().from(orderNumber).all()).toHaveLength(orderCountBefore);
    expect(db.select().from(inboundRecord).all()).toHaveLength(0);
    expect(db.select().from(outboundRecord).all()).toHaveLength(0);
    expect(db.select().from(stocktakeOrder).all()).toHaveLength(1);
    expect(stocktakeId).toBeTruthy();
  });

  it('filters products by the equipment ledger transfer status', async () => {
    await db.insert(product).values([
      { id: 'transfer-a', name: 'Transfer A', code: 'TRANSFER-A', currentStock: 1, safetyStock: 0, assetLedger: { '\u8bbe\u5907\u72b6\u6001': '\u8c03\u62e8' } },
      { id: 'transfer-b', name: 'Transfer B', code: 'TRANSFER-B', currentStock: 1, safetyStock: 0, assetLedger: { '\u8bbe\u5907\u72b6\u6001': '\u5728\u5e93' } },
    ]).run();
    const result = await products.findAll({ status: 'transferred' });
    expect(result.items.map((item) => item.id)).toEqual(['transfer-a']);
    expect(result.total).toBe(1);
  });

  it('applies all SQLite migrations once and keeps their recorded checksums', () => {
    const migrationDirectory = join(process.cwd(), 'server', 'database', 'sqlite', 'migrations');
    expect(runSqliteMigrations(native, migrationDirectory)).toEqual([]);
    const applied = native.prepare('SELECT migration_id, length(sha256) AS hash_length FROM app_schema_migrations ORDER BY migration_id').all() as Array<{ migration_id: string; hash_length: number }>;
    expect(applied.map((row) => row.migration_id)).toEqual([
      '0001_core_inventory.sql',
      '0002_remaining_business.sql',
      '0003_unique_order_number.sql',
      '0004_inventory_transaction_indexes.sql',
      '0005_movement_idempotency.sql',
      '0006_remove_schema_probe.sql',
      '0007_local_auth_users.sql',
    ]);
    expect(applied.every((row) => row.hash_length === 64)).toBe(true);
  });

  it('locks all products in a stocktake through pending review and releases them after approval', async () => {
    await addProduct('p1');
    const stocktakeId = await startPendingReview('p1');
    const inboundRecordBefore = { items: [{ productId: 'p1', quantity: 1 }], operator: 'operator' };
    const outboundRecordBefore = { items: [{ productId: 'p1', quantity: 1 }], operator: 'operator' };

    await expect(inbound.create(inboundRecordBefore, 'operator')).rejects.toThrow('盘点');
    await expect(outbound.create(outboundRecordBefore, 'operator')).rejects.toThrow('盘点');
    await expect(products.update('p1', { currentStock: 11 }, 'operator')).rejects.toThrow('盘点');
    await expect(stocktake.create({ productIds: ['p1'] }, 'admin', 'other', 'reviewer')).rejects.toThrow('锁定');

    await stocktake.approve(stocktakeId, 'reviewer');
    await expect(inbound.create(inboundRecordBefore, 'operator')).resolves.toBeDefined();
    expect(db.select().from(product).all()[0].currentStock).toBe(8);
  });

  it('blocks quantity edits and deletion of linked movement records while locked', async () => {
    await addProduct('p2', 20);
    const inRecord = await inbound.create({ items: [{ productId: 'p2', quantity: 2 }], operator: 'operator' }, 'operator');
    const outRecord = await outbound.create({ items: [{ productId: 'p2', quantity: 1 }], operator: 'operator' }, 'operator');
    await startPendingReview('p2');

    await expect(inbound.update(inRecord.id, { quantity: 3 }, 'operator')).rejects.toThrow('盘点');
    await expect(inbound.remove(inRecord.id)).rejects.toThrow('盘点');
    await expect(outbound.update(outRecord.id, { quantity: 2 }, 'operator')).rejects.toThrow('盘点');
    await expect(outbound.remove(outRecord.id)).rejects.toThrow('盘点');
    expect(db.select().from(product).all()[0].currentStock).toBe(21);
    expect(db.select().from(inboundRecord).all()).toHaveLength(1);
    expect(db.select().from(outboundRecord).all()).toHaveLength(1);
  });

  it('serializes competing outbound requests and never allows negative inventory', async () => {
    await addProduct('p3', 5);
    const results = await Promise.allSettled([
      outbound.create({ items: [{ productId: 'p3', quantity: 4 }], operator: 'a' }, 'a'),
      outbound.create({ items: [{ productId: 'p3', quantity: 4 }], operator: 'b' }, 'b'),
    ]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1);
    expect(db.select().from(product).all()[0].currentStock).toBe(1);
    expect(db.select().from(outboundRecord).all()).toHaveLength(1);
    expect(db.select().from(orderNumber).all()).toHaveLength(1);
  });

  it('rejects duplicate product lines and rolls back stock plus records on failed movement', async () => {
    await addProduct('p4', 2);
    await addProduct('p4b', 0);
    await expect(outbound.create({ items: [{ productId: 'p4', quantity: 1 }, { productId: 'p4', quantity: 1 }], operator: 'a' }, 'a')).rejects.toThrow('合并');
    await expect(outbound.create({ items: [{ productId: 'p4', quantity: 3 }], operator: 'a' }, 'a')).rejects.toThrow('库存不足');
    await expect(outbound.create({ items: [{ productId: 'p4', quantity: 1 }, { productId: 'p4b', quantity: 1 }], operator: 'a' }, 'a')).rejects.toThrow('库存不足');
    expect(db.select().from(product).all()[0].currentStock).toBe(2);
    expect(db.select().from(outboundRecord).all()).toHaveLength(0);
    expect(db.select().from(orderNumber).all()).toHaveLength(0);
  });

  it('applies stocktake adjustments once and refreshes stock alerts atomically', async () => {
    await addProduct('p5', 10, 9);
    const stocktakeId = await startPendingReview('p5');
    await stocktake.approve(stocktakeId, 'reviewer');
    await stocktake.approve(stocktakeId, 'reviewer');

    expect(db.select().from(product).all()[0].currentStock).toBe(7);
    expect(db.select().from(stockAdjustment).all()).toHaveLength(1);
    expect(db.select().from(alertRecord).all()).toHaveLength(1);
    expect(db.select().from(stocktakeItem).all()[0].differenceQuantity).toBe(-3);
  });

  it('releases a stocktake lock on cancellation without applying stock changes', async () => {
    await addProduct('p6', 10);
    const stocktakeId = await stocktake.create({ productIds: ['p6'] }, 'admin', 'operator', 'reviewer').then((row) => row.id);
    await stocktake.cancel(stocktakeId);
    await expect(outbound.create({ items: [{ productId: 'p6', quantity: 1 }], operator: 'operator' }, 'operator')).resolves.toBeDefined();
    expect(db.select().from(product).all()[0].currentStock).toBe(9);
    expect(db.select().from(stockAdjustment).all()).toHaveLength(0);
  });

  it('replays inbound and outbound creates by idempotency key without duplicating stock movements', async () => {
    await addProduct('p9', 10);
    const inboundRequest = { idempotencyKey: 'inbound-request-1', items: [{ productId: 'p9', quantity: 2 }], operator: 'operator' };
    const firstInbound = await inbound.create(inboundRequest, 'operator');
    const replayedInbound = await inbound.create(inboundRequest, 'operator');
    expect(replayedInbound.id).toBe(firstInbound.id);
    expect(db.select().from(product).all()[0].currentStock).toBe(12);
    expect(db.select().from(inboundRecord).all()).toHaveLength(1);

    const outboundRequest = { idempotencyKey: 'outbound-request-1', items: [{ productId: 'p9', quantity: 3 }], operator: 'operator' };
    const firstOutbound = await outbound.create(outboundRequest, 'operator');
    const replayedOutbound = await outbound.create(outboundRequest, 'operator');
    expect(replayedOutbound.id).toBe(firstOutbound.id);
    expect(db.select().from(product).all()[0].currentStock).toBe(9);
    expect(db.select().from(outboundRecord).all()).toHaveLength(1);
    expect(db.select().from(orderNumber).all()).toHaveLength(2);
    await expect(inbound.create({ ...inboundRequest, items: [{ productId: 'p9', quantity: 4 }] }, 'operator')).rejects.toThrow('幂等键');
  });

  it('rejects overlapping stocktake items and refuses approval if the book quantity changed', async () => {
    await addProduct('p7', 10);
    await addProduct('p8', 10);
    const first = await stocktake.create({ productIds: ['p7'] }, 'admin', 'operator', 'reviewer');
    const second = await stocktake.create({ productIds: ['p8'] }, 'admin', 'operator', 'reviewer');
    await expect(stocktake.addItem(second.id, { productId: 'p7' })).rejects.toThrow('锁定');
    await stocktake.updateItem(first.id, first.items[0].id, { actualQuantity: 7 });
    await stocktake.submit(first.id);
    await stocktake.confirm(first.id, 'operator');

    native.prepare('UPDATE product SET current_stock = 11 WHERE id = ?').run('p7');
    await expect(stocktake.approve(first.id, 'reviewer')).rejects.toThrow('发生库存变化');
    expect(db.select().from(product).all().find((item) => item.id === 'p7')?.currentStock).toBe(11);
    expect(db.select().from(stockAdjustment).all()).toHaveLength(0);
    expect(db.select().from(stocktakeOrder).all().find((item) => item.id === first.id)?.status).toBe('pending_review');
  });
});
