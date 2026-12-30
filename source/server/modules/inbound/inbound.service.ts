import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { and, desc, eq, gte, inArray, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import * as sqliteSchema from '@server/database/sqlite/business.schema';
import { alertRecord, inboundRecord, product } from '@server/database/sqlite/business.schema';
import { LOCAL_DRIZZLE_DATABASE } from '@server/database/sqlite/tokens';
import { assertProductsNotLockedByStocktake } from '@server/database/sqlite/inventory-lock';
import { hashRequestPayload, validateIdempotencyKey } from '@server/database/sqlite/request-idempotency';
import type { CreateInboundRequest, InboundItem, InboundListParams, InboundListResponse, InboundRecord as IInboundRecord, UpdateInboundRequest } from '@shared/api.interface';
import { inventoryColumns } from '@shared/api.interface';
import { OrderNumberService } from '../order-number/order-number.service';

type StoredInbound = typeof inboundRecord.$inferSelect;

@Injectable()
export class InboundService {
  constructor(
    @Inject(LOCAL_DRIZZLE_DATABASE) private readonly db: BetterSQLite3Database<typeof sqliteSchema>,
    private readonly orderNumberService: OrderNumberService,
  ) {}

  async create(data: CreateInboundRequest, userId: string): Promise<IInboundRecord> {
    if (!data.items?.length) throw new BadRequestException('请至少选择一个货品');
    if (data.items.some((item) => !Number.isSafeInteger(item.quantity) || item.quantity <= 0)) {
      throw new BadRequestException('每项入库数量必须是正整数');
    }
    if (new Set(data.items.map((item) => item.productId)).size !== data.items.length) {
      throw new BadRequestException('同一商品请合并为一条入库明细');
    }
    const idempotencyKey = validateIdempotencyKey(data.idempotencyKey);
    const requestHash = idempotencyKey ? hashRequestPayload({
      items: data.items, operator: data.operator, warehouse: data.warehouse, remark: data.remark,
      inType: data.inType || 'tear_order', attachments: data.attachments || [],
    }) : undefined;
    const recordId = randomUUID();
    const result = this.db.transaction((tx) => {
      const productIds = [...new Set(data.items.map((item) => item.productId))];
      if (idempotencyKey) {
        const [existing] = tx.select().from(inboundRecord).where(eq(inboundRecord.idempotencyKey, idempotencyKey)).all();
        if (existing) {
          if (existing.requestHash !== requestHash) throw new ConflictException('幂等键已用于不同的入库请求');
          const items = (existing.items || []) as InboundItem[];
          const existingProducts = tx.select().from(product).where(inArray(product.id, [...new Set(items.map((item) => item.productId))])).all();
          return { record: existing, items, totalQuantity: items.reduce((sum, item) => sum + item.quantity, 0), productMap: new Map(existingProducts.map((item) => [item.id, item])) };
        }
      }
      assertProductsNotLockedByStocktake(tx, productIds);
      const products = tx.select().from(product).where(inArray(product.id, productIds)).all();
      const productMap = new Map(products.map((item) => [item.id, item]));
      if (productMap.size !== productIds.length) throw new NotFoundException('部分商品不存在');
      const orderNo = this.orderNumberService.generateOrderNumberInTransaction(tx, 'inbound', recordId);

      const items = data.items.map((item) => ({ ...item, productName: productMap.get(item.productId)!.name }));
      const first = items[0];
      const totalQuantity = items.reduce((sum, item) => sum + item.quantity, 0);
      const now = new Date().toISOString();
      const [record] = tx.insert(inboundRecord).values({
        id: recordId, productId: first.productId, quantity: first.quantity, operator: data.operator,
        warehouse: data.warehouse, remark: data.remark, orderNo, inType: data.inType || 'tear_order',
        attachments: data.attachments || [], items, createdBy: userId, updatedBy: userId,
        idempotencyKey, requestHash,
        createdAt: now, updatedAt: now,
      }).returning().all();

      const updatedProducts: (typeof product.$inferSelect)[] = [];
      for (const item of items) {
        const current = productMap.get(item.productId)!;
        const ledger = data.inType === 'return' ? {
          ...(current.assetLedger || {}),
          [inventoryColumns[12]]: '在库', [inventoryColumns[13]]: '', [inventoryColumns[14]]: '',
          [inventoryColumns[11]]: now.slice(0, 10).replaceAll('-', ''),
        } : undefined;
        const [updated] = tx.update(product).set({
          currentStock: sql`${product.currentStock} + ${item.quantity}`,
          ...(ledger ? { assetLedger: ledger } : {}), updatedAt: now, updatedBy: userId,
        }).where(eq(product.id, item.productId)).returning().all();
        if (!updated) throw new ConflictException(`商品 ${item.productId} 已变化，请重试`);
        updatedProducts.push(updated);
      }
      this.refreshAlerts(tx, updatedProducts, now);
      return { record, items, totalQuantity, productMap };
    }, { behavior: 'immediate' });
    return this.toRecord(result.record, result.items, result.productMap.get(result.items[0].productId)?.name, result.totalQuantity);
  }

  async findAll(params: InboundListParams): Promise<InboundListResponse> {
    const { page = 1, pageSize = 20, productId, orderNo, inType, keyword, startDate, endDate } = params;
    let records = this.db.select().from(inboundRecord).orderBy(desc(inboundRecord.createdAt)).all();
    records = records.filter((record) => {
      const items = record.items || [];
      if (productId && record.productId !== productId && !items.some((item) => item.productId === productId)) return false;
      if (orderNo && !record.orderNo?.includes(orderNo)) return false;
      if (inType && record.inType !== inType) return false;
      if (startDate && record.createdAt < new Date(startDate).toISOString()) return false;
      if (endDate && record.createdAt > new Date(endDate).toISOString()) return false;
      if (keyword) {
        const term = keyword.toLocaleLowerCase();
        const found = [record.orderNo, record.operator, record.warehouse, ...items.map((item) => item.productName)]
          .some((value) => value?.toLocaleLowerCase().includes(term));
        if (!found) return false;
      }
      return true;
    });
    const total = records.length;
    records = records.slice((page - 1) * pageSize, page * pageSize);
    const ids = [...new Set(records.flatMap((record) => [record.productId, ...(record.items || []).map((item) => item.productId)]))];
    const products = ids.length ? this.db.select().from(product).where(inArray(product.id, ids)).all() : [];
    const productMap = new Map(products.map((item) => [item.id, item]));
    return { items: records.map((record) => {
      const items = (record.items || []) as InboundItem[];
      return this.toRecord(record, items, productMap.get(items[0]?.productId || record.productId)?.name, items.reduce((sum, item) => sum + item.quantity, 0));
    }), total, page, pageSize };
  }

  async findOne(id: string): Promise<IInboundRecord & { product: typeof product.$inferSelect }> {
    const [record] = this.db.select().from(inboundRecord).where(eq(inboundRecord.id, id)).all();
    if (!record) throw new NotFoundException('入库记录不存在');
    const items = (record.items || []) as InboundItem[];
    const [productData] = this.db.select().from(product).where(eq(product.id, items[0]?.productId || record.productId)).all();
    if (!productData) throw new NotFoundException('关联商品不存在');
    return { ...this.toRecord(record, items, productData.name, items.reduce((sum, item) => sum + item.quantity, 0)), product: productData };
  }

  async update(id: string, data: UpdateInboundRequest, userId?: string): Promise<IInboundRecord> {
    if (data.quantity !== undefined && (!Number.isSafeInteger(data.quantity) || data.quantity <= 0)) throw new BadRequestException('数量必须是正整数');
    const result = this.db.transaction((tx) => {
      const [existing] = tx.select().from(inboundRecord).where(eq(inboundRecord.id, id)).all();
      if (!existing) throw new NotFoundException('入库记录不存在');
      const oldItems = (existing.items || []) as InboundItem[];
      assertProductsNotLockedByStocktake(tx, oldItems.map((item) => item.productId).length
        ? oldItems.map((item) => item.productId) : [existing.productId]);
      if (data.quantity !== undefined && oldItems.length > 1) throw new BadRequestException('多商品单据暂不支持编辑数量，请删除后重新创建');
      const first = oldItems[0] || { productId: existing.productId, quantity: existing.quantity };
      const nextQuantity = data.quantity ?? first.quantity;
      const diff = nextQuantity - first.quantity;
      const now = new Date().toISOString();
      let updatedProduct: typeof product.$inferSelect | undefined;
      if (diff !== 0) {
        const query = tx.update(product).set({ currentStock: sql`${product.currentStock} + ${diff}`, updatedAt: now, updatedBy: userId })
          .where(and(eq(product.id, first.productId), ...(diff < 0 ? [gte(product.currentStock, -diff)] : []))).returning().all();
        [updatedProduct] = query;
        if (!updatedProduct) throw new ConflictException('库存不足，无法减少入库数量');
      }
      const items = oldItems.length
        ? oldItems.map((item, index) => ({ ...item, productName: item.productName || '', ...(index === 0 ? { quantity: nextQuantity } : {}) }))
        : [{ ...first, productName: first.productName || '', quantity: nextQuantity }];
      const [record] = tx.update(inboundRecord).set({
        ...(data.quantity !== undefined ? { quantity: nextQuantity, items } : {}),
        ...(data.operator !== undefined ? { operator: data.operator } : {}),
        ...(data.attachments !== undefined ? { attachments: data.attachments || [] } : {}),
        ...(userId !== undefined ? { updatedBy: userId } : {}), updatedAt: now,
      }).where(eq(inboundRecord.id, id)).returning().all();
      if (updatedProduct) this.refreshAlerts(tx, [updatedProduct], now);
      const [productData] = tx.select().from(product).where(eq(product.id, first.productId)).all();
      return { record, items, productData };
    }, { behavior: 'immediate' });
    return this.toRecord(result.record, result.items, result.productData?.name, result.items.reduce((sum, item) => sum + item.quantity, 0));
  }

  async remove(id: string): Promise<void> {
    this.db.transaction((tx) => {
      const [existing] = tx.select().from(inboundRecord).where(eq(inboundRecord.id, id)).all();
      if (!existing) throw new NotFoundException('入库记录不存在');
      const items = (existing.items || [{ productId: existing.productId, quantity: existing.quantity }]) as InboundItem[];
      assertProductsNotLockedByStocktake(tx, items.map((item) => item.productId));
      const now = new Date().toISOString();
      const updatedProducts: (typeof product.$inferSelect)[] = [];
      for (const item of items) {
        const [updated] = tx.update(product).set({ currentStock: sql`${product.currentStock} - ${item.quantity}`, updatedAt: now })
          .where(and(eq(product.id, item.productId), gte(product.currentStock, item.quantity))).returning().all();
        if (!updated) throw new ConflictException('库存不足，无法撤销入库单');
        updatedProducts.push(updated);
      }
      tx.delete(inboundRecord).where(eq(inboundRecord.id, id)).run();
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

  private toRecord(record: StoredInbound, items: InboundItem[], productName?: string, totalQuantity = 0): IInboundRecord {
    return {
      id: record.id, productId: items[0]?.productId || record.productId, productName: productName || items[0]?.productName || '',
      quantity: record.quantity, operator: record.operator, warehouse: record.warehouse || undefined,
      remark: record.remark || undefined, orderNo: record.orderNo || undefined,
      inType: (record.inType as IInboundRecord['inType']) || 'tear_order', attachments: record.attachments || [],
      attachmentCount: (record.attachments || []).length, items, itemCount: items.length, totalQuantity,
      createdAt: record.createdAt,
    };
  }
}
