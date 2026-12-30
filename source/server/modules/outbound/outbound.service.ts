import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { and, desc, eq, gte, inArray, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import * as sqliteSchema from '@server/database/sqlite/business.schema';
import { alertRecord, outboundRecord, product } from '@server/database/sqlite/business.schema';
import { LOCAL_DRIZZLE_DATABASE } from '@server/database/sqlite/tokens';
import { assertProductsNotLockedByStocktake } from '@server/database/sqlite/inventory-lock';
import { hashRequestPayload, validateIdempotencyKey } from '@server/database/sqlite/request-idempotency';
import type { CreateOutboundRequest, OutboundItem, OutboundListParams, OutboundListResponse, OutboundRecord as IOutboundRecord, UpdateOutboundRequest } from '@shared/api.interface';
import { inventoryColumns, OutboundTypeMap } from '@shared/api.interface';
import { OrderNumberService } from '../order-number/order-number.service';

type StoredOutbound = typeof outboundRecord.$inferSelect;

@Injectable()
export class OutboundService {
  constructor(
    @Inject(LOCAL_DRIZZLE_DATABASE) private readonly db: BetterSQLite3Database<typeof sqliteSchema>,
    private readonly orderNumberService: OrderNumberService,
  ) {}

  async create(data: CreateOutboundRequest, userId: string): Promise<IOutboundRecord> {
    const type = data.outType ?? data.outboundType ?? 'requisition';
    if (!Object.hasOwn(OutboundTypeMap, type) || (data.outboundType !== undefined && data.outboundType !== type)) {
      throw new BadRequestException('出库类型无效');
    }
    if (!data.items?.length) throw new BadRequestException('请至少选择一个货品');
    if (data.items.some((item) => !Number.isSafeInteger(item.quantity) || item.quantity <= 0)) {
      throw new BadRequestException('每项出库数量必须是正整数');
    }
    if (new Set(data.items.map((item) => item.productId)).size !== data.items.length) {
      throw new BadRequestException('同一商品请合并为一条出库明细');
    }
    const idempotencyKey = validateIdempotencyKey(data.idempotencyKey);
    const requestHash = idempotencyKey ? hashRequestPayload({
      items: data.items, operator: data.operator, warehouse: data.warehouse, remark: data.remark,
      outType: type, sourceWarehouse: data.sourceWarehouse, attachments: data.attachments || [],
    }) : undefined;
    const recordId = randomUUID();
    const result = this.db.transaction((tx) => {
      const ids = [...new Set(data.items.map((item) => item.productId))];
      if (idempotencyKey) {
        const [existing] = tx.select().from(outboundRecord).where(eq(outboundRecord.idempotencyKey, idempotencyKey)).all();
        if (existing) {
          if (existing.requestHash !== requestHash) throw new ConflictException('幂等键已用于不同的出库请求');
          const items = (existing.items || []) as OutboundItem[];
          const existingProducts = tx.select().from(product).where(inArray(product.id, [...new Set(items.map((item) => item.productId))])).all();
          return { record: existing, items, productMap: new Map(existingProducts.map((item) => [item.id, item])), totalQuantity: items.reduce((sum, item) => sum + item.quantity, 0) };
        }
      }
      assertProductsNotLockedByStocktake(tx, ids);
      const products = tx.select().from(product).where(inArray(product.id, ids)).all();
      const productMap = new Map(products.map((item) => [item.id, item]));
      if (productMap.size !== ids.length) throw new NotFoundException('部分商品不存在');
      const orderNo = this.orderNumberService.generateOrderNumberInTransaction(tx, 'outbound', recordId);

      const now = new Date().toISOString();
      const today = now.slice(0, 10).replaceAll('-', '');
      const updatedProducts: (typeof product.$inferSelect)[] = [];
      const items: OutboundItem[] = [];
      for (const requested of data.items) {
        const current = tx.select().from(product).where(eq(product.id, requested.productId)).get();
        if (!current) throw new NotFoundException(`商品不存在 ${requested.productId}`);
        const ledger = {
          ...(current.assetLedger || {}), ...(requested.assetLedger || {}),
          [inventoryColumns[8]]: type === 'requisition' ? '领用出库' : type,
          [inventoryColumns[10]]: today, [inventoryColumns[2]]: String(requested.quantity),
          关联出库单号: orderNo,
        };
        const [updated] = tx.update(product).set({
          currentStock: sql`${product.currentStock} - ${requested.quantity}`, assetLedger: ledger,
          updatedAt: now, updatedBy: userId,
        }).where(and(eq(product.id, requested.productId), gte(product.currentStock, requested.quantity))).returning().all();
        if (!updated) throw new ConflictException(`库存不足: ${current.name}，出库数量 ${requested.quantity}`);
        updatedProducts.push(updated);
        items.push({ ...requested, productName: current.name, stockAfter: updated.currentStock ?? 0 });
      }
      const first = items[0];
      const [record] = tx.insert(outboundRecord).values({
        id: recordId, productId: first.productId, quantity: first.quantity, operator: data.operator,
        warehouse: data.warehouse, remark: data.remark, orderNo, outType: type, outboundType: type,
        sourceWarehouse: data.sourceWarehouse || null, attachments: data.attachments || [], items,
        createdBy: userId, updatedBy: userId, createdAt: now, updatedAt: now,
        idempotencyKey, requestHash,
      }).returning().all();
      this.refreshAlerts(tx, updatedProducts, now);
      return { record, items, productMap, totalQuantity: items.reduce((sum, item) => sum + item.quantity, 0) };
    }, { behavior: 'immediate' });
    return this.toRecord(result.record, result.items, result.productMap.get(result.items[0].productId)?.name, result.totalQuantity);
  }

  async findAll(params: OutboundListParams): Promise<OutboundListResponse> {
    const { page = 1, pageSize = 20, productId, orderNo, outType, outboundType, keyword, startDate, endDate } = params;
    let records = this.db.select().from(outboundRecord).orderBy(desc(outboundRecord.createdAt)).all();
    records = records.filter((record) => {
      const items = record.items || [];
      if (productId && record.productId !== productId && !items.some((item) => item.productId === productId)) return false;
      if (orderNo && !record.orderNo?.includes(orderNo)) return false;
      if (outType && record.outType !== outType) return false;
      if (outboundType && record.outboundType !== outboundType) return false;
      if (startDate && record.createdAt < new Date(startDate).toISOString()) return false;
      if (endDate && record.createdAt > new Date(endDate).toISOString()) return false;
      if (keyword) {
        const term = keyword.toLocaleLowerCase();
        if (![record.orderNo, record.operator, record.warehouse, ...items.map((item) => item.productName)].some((value) => value?.toLocaleLowerCase().includes(term))) return false;
      }
      return true;
    });
    const total = records.length;
    records = records.slice((page - 1) * pageSize, page * pageSize);
    const ids = [...new Set(records.flatMap((record) => [record.productId, ...(record.items || []).map((item) => item.productId)]))];
    const products = ids.length ? this.db.select().from(product).where(inArray(product.id, ids)).all() : [];
    const productMap = new Map(products.map((item) => [item.id, item]));
    return { items: records.map((record) => {
      const items = (record.items || []) as OutboundItem[];
      return this.toRecord(record, items, productMap.get(items[0]?.productId || record.productId)?.name, items.reduce((sum, item) => sum + item.quantity, 0));
    }), total, page, pageSize };
  }

  async findOne(id: string): Promise<IOutboundRecord & { product: typeof product.$inferSelect }> {
    const [record] = this.db.select().from(outboundRecord).where(eq(outboundRecord.id, id)).all();
    if (!record) throw new NotFoundException('出库记录不存在');
    const items = (record.items || []) as OutboundItem[];
    const productId = items[0]?.productId || record.productId;
    const [productData] = this.db.select().from(product).where(eq(product.id, productId)).all();
    if (!productData) throw new NotFoundException('关联商品不存在');
    return { ...this.toRecord(record, items, productData.name, items.reduce((sum, item) => sum + item.quantity, 0)), product: productData };
  }

  async update(id: string, data: UpdateOutboundRequest, userId?: string): Promise<IOutboundRecord> {
    if (data.quantity !== undefined && (!Number.isSafeInteger(data.quantity) || data.quantity <= 0)) throw new BadRequestException('数量必须是正整数');
    const result = this.db.transaction((tx) => {
      const [existing] = tx.select().from(outboundRecord).where(eq(outboundRecord.id, id)).all();
      if (!existing) throw new NotFoundException('出库记录不存在');
      const oldItems = (existing.items || []) as OutboundItem[];
      assertProductsNotLockedByStocktake(tx, oldItems.map((item) => item.productId).length
        ? oldItems.map((item) => item.productId) : [existing.productId]);
      if (data.quantity !== undefined && oldItems.length > 1) throw new BadRequestException('多商品单据暂不支持编辑数量，请删除后重新创建');
      const first = oldItems[0] || { productId: existing.productId, quantity: existing.quantity };
      const nextQuantity = data.quantity ?? first.quantity;
      const quantityDiff = nextQuantity - first.quantity;
      const stockDiff = -quantityDiff;
      const now = new Date().toISOString();
      let updatedProduct: typeof product.$inferSelect | undefined;
      if (stockDiff !== 0) {
        const [updated] = tx.update(product).set({ currentStock: sql`${product.currentStock} + ${stockDiff}`, updatedAt: now, updatedBy: userId })
          .where(and(eq(product.id, first.productId), ...(stockDiff < 0 ? [gte(product.currentStock, -stockDiff)] : []))).returning().all();
        if (!updated) throw new ConflictException('库存不足，无法增加出库数量');
        updatedProduct = updated;
      }
      const items = oldItems.length
        ? oldItems.map((item, index) => ({ ...item, productName: item.productName || '', ...(index === 0 ? { quantity: nextQuantity, ...(updatedProduct ? { stockAfter: updatedProduct.currentStock ?? 0 } : {}) } : {}) }))
        : [{ ...first, productName: first.productName || '', quantity: nextQuantity, ...(updatedProduct ? { stockAfter: updatedProduct.currentStock ?? 0 } : {}) }];
      const [record] = tx.update(outboundRecord).set({
        ...(data.quantity !== undefined ? { quantity: nextQuantity, items } : {}),
        ...(data.operator !== undefined ? { operator: data.operator } : {}),
        ...(data.attachments !== undefined ? { attachments: data.attachments || [] } : {}),
        ...(userId !== undefined ? { updatedBy: userId } : {}), updatedAt: now,
      }).where(eq(outboundRecord.id, id)).returning().all();
      if (updatedProduct) this.refreshAlerts(tx, [updatedProduct], now);
      const [productData] = tx.select().from(product).where(eq(product.id, first.productId)).all();
      return { record, items, productData };
    }, { behavior: 'immediate' });
    return this.toRecord(result.record, result.items, result.productData?.name, result.items.reduce((sum, item) => sum + item.quantity, 0));
  }

  async remove(id: string): Promise<void> {
    this.db.transaction((tx) => {
      const [existing] = tx.select().from(outboundRecord).where(eq(outboundRecord.id, id)).all();
      if (!existing) throw new NotFoundException('出库记录不存在');
      const items = (existing.items || [{ productId: existing.productId, quantity: existing.quantity }]) as OutboundItem[];
      assertProductsNotLockedByStocktake(tx, items.map((item) => item.productId));
      const now = new Date().toISOString();
      const updatedProducts: (typeof product.$inferSelect)[] = [];
      for (const item of items) {
        const [updated] = tx.update(product).set({ currentStock: sql`${product.currentStock} + ${item.quantity}`, updatedAt: now })
          .where(eq(product.id, item.productId)).returning().all();
        if (!updated) throw new ConflictException(`商品 ${item.productId} 不存在，无法撤销出库单`);
        updatedProducts.push(updated);
      }
      tx.delete(outboundRecord).where(eq(outboundRecord.id, id)).run();
      this.refreshAlerts(tx, updatedProducts, now);
    }, { behavior: 'immediate' });
  }

  private refreshAlerts(tx: Parameters<Parameters<typeof this.db.transaction>[0]>[0], products: (typeof product.$inferSelect)[], now: string) {
    for (const item of products) {
      const low = (item.currentStock ?? 0) < (item.safetyStock ?? 0);
      const existing = tx.select().from(alertRecord).where(and(eq(alertRecord.productId, item.id), inArray(alertRecord.alertType, ['emergency', 'low_stock', 'out_of_stock']), eq(alertRecord.isHandled, false))).all();
      if (low && !existing.length) {
        tx.insert(alertRecord).values({ productId: item.id, productName: item.name, alertType: 'emergency', currentStock: item.currentStock ?? 0, safetyStock: item.safetyStock ?? 0, shortAmount: (item.safetyStock ?? 0) - (item.currentStock ?? 0), createdAt: now }).run();
      } else if (low && existing.length) {
        const [primary, ...duplicates] = existing;
        tx.update(alertRecord).set({ alertType: 'emergency', productName: item.name, currentStock: item.currentStock ?? 0, safetyStock: item.safetyStock ?? 0, shortAmount: (item.safetyStock ?? 0) - (item.currentStock ?? 0), updatedAt: now }).where(eq(alertRecord.id, primary.id)).run();
        for (const duplicate of duplicates) tx.update(alertRecord).set({ isHandled: true, handledAt: now, updatedAt: now }).where(eq(alertRecord.id, duplicate.id)).run();
      } else if (!low && existing.length) {
        for (const alert of existing) tx.update(alertRecord).set({ isHandled: true, handledAt: now, updatedAt: now }).where(eq(alertRecord.id, alert.id)).run();
      }
    }
  }

  private toRecord(record: StoredOutbound, items: OutboundItem[], productName?: string, totalQuantity = 0): IOutboundRecord {
    return {
      id: record.id, productId: items[0]?.productId || record.productId, productName: productName || items[0]?.productName || '',
      quantity: record.quantity, operator: record.operator, warehouse: record.warehouse || undefined,
      remark: record.remark || undefined, orderNo: record.orderNo || undefined,
      outType: (record.outType as IOutboundRecord['outType']) || 'requisition', outboundType: record.outboundType || 'requisition',
      sourceWarehouse: record.sourceWarehouse || undefined, attachments: record.attachments || [],
      attachmentCount: (record.attachments || []).length, items, itemCount: items.length, totalQuantity,
      createdAt: record.createdAt,
    };
  }
}
