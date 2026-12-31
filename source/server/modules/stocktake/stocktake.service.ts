import { BadRequestException, ConflictException, Injectable, NotFoundException, Inject } from '@nestjs/common';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import * as sqliteSchema from '@server/database/sqlite/business.schema';
import { alertRecord, stocktakeOrder, stocktakeItem, stockAdjustment, product } from '@server/database/sqlite/business.schema';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { randomUUID } from 'crypto';
import { LOCAL_DRIZZLE_DATABASE } from '@server/database/sqlite/tokens';

@Injectable()
export class StocktakeService {
  constructor(
    @Inject(LOCAL_DRIZZLE_DATABASE) private readonly db: BetterSQLite3Database<typeof sqliteSchema>,
  ) {}

  list() {
    return this.db.select().from(stocktakeOrder).orderBy(desc(stocktakeOrder.createdAt)).all();
  }

  async get(id: string) {
    const [order] = this.db.select().from(stocktakeOrder).where(eq(stocktakeOrder.id, id)).all();
    if (!order) throw new NotFoundException('盘点单不存在');
    const items = this.db.select().from(stocktakeItem).where(eq(stocktakeItem.stocktakeId, id)).all();
    return { ...order, items };
  }

  async create(body: { productIds?: string[]; warehouse?: string; remark?: string; operatorId?: string; reviewerId?: string }, userId: string, operatorId: string, reviewerId: string | null) {
    const id = randomUUID();
    const order = this.db.transaction((tx) => {
      const requestedIds = body.productIds?.length ? [...new Set(body.productIds)] : undefined;
      const products = requestedIds
        ? tx.select().from(product).where(inArray(product.id, requestedIds)).all()
        : tx.select().from(product).orderBy(desc(product.createdAt)).all();
      if (!products.length) throw new BadRequestException('没有可盘点的商品');
      if (requestedIds && products.length !== requestedIds.length) throw new NotFoundException('部分商品不存在');
      const ids = products.map((p) => p.id);
      const existingLock = tx.select({ productId: stocktakeItem.productId, orderNo: stocktakeOrder.orderNo })
        .from(stocktakeItem)
        .innerJoin(stocktakeOrder, eq(stocktakeItem.stocktakeId, stocktakeOrder.id))
        .where(and(inArray(stocktakeItem.productId, ids), inArray(stocktakeOrder.status, ['counting', 'pending_confirm', 'pending_review'])))
        .limit(1).all()[0];
      if (existingLock) throw new ConflictException(`商品已被未完成的盘点单 ${existingLock.orderNo} 锁定`);

      const [created] = tx.insert(stocktakeOrder).values({
        id,
        orderNo: `PD${Date.now()}-${id.slice(0, 8)}`,
        warehouse: body.warehouse,
        remark: body.remark,
        status: 'counting',
        createdBy: userId,
        operatorId,
        reviewerId,
      }).returning().all();
      tx.insert(stocktakeItem).values(products.map((p) => ({
        id: randomUUID(), stocktakeId: id, productId: p.id, productName: p.name,
        productCode: p.code, bookQuantity: p.currentStock ?? 0,
        actualQuantity: p.currentStock ?? 0, differenceQuantity: 0,
      }))).run();
      return created;
    }, { behavior: 'immediate' });
    return this.get(order.id);
  }

  async updateItem(id: string, itemId: string, body: { actualQuantity: number; reason?: string }) {
    if (!Number.isSafeInteger(body.actualQuantity) || body.actualQuantity < 0) throw new BadRequestException('实盘数量必须是非负整数');
    return this.db.transaction((tx) => {
      const [order] = tx.select().from(stocktakeOrder).where(eq(stocktakeOrder.id, id)).all();
      if (!order || order.status !== 'counting') throw new ConflictException('盘点单不可修改');
      const [item] = tx.select().from(stocktakeItem).where(and(eq(stocktakeItem.id, itemId), eq(stocktakeItem.stocktakeId, id))).all();
      if (!item) throw new NotFoundException('盘点明细不存在');
      const [updated] = tx.update(stocktakeItem)
        .set({ actualQuantity: body.actualQuantity, differenceQuantity: body.actualQuantity - item.bookQuantity, reason: body.reason })
        .where(eq(stocktakeItem.id, itemId)).returning().all();
      return updated;
    }, { behavior: 'immediate' });
  }

  async addItem(id: string, body: { productId: string; actualQuantity?: number; reason?: string }) {
    if (body.actualQuantity !== undefined && (!Number.isSafeInteger(body.actualQuantity) || body.actualQuantity < 0)) {
      throw new BadRequestException('实盘数量必须是非负整数');
    }
    return this.db.transaction((tx) => {
      const [order] = tx.select().from(stocktakeOrder).where(eq(stocktakeOrder.id, id)).all();
      if (!order || order.status !== 'counting') throw new ConflictException('盘点单不可修改');
      const [p] = tx.select().from(product).where(eq(product.id, body.productId)).all();
      if (!p) throw new NotFoundException('商品不存在');
      const [existing] = tx.select().from(stocktakeItem)
        .where(and(eq(stocktakeItem.stocktakeId, id), eq(stocktakeItem.productId, body.productId))).all();
      if (existing) throw new ConflictException('该商品已在盘点表中');
      const [activeOwner] = tx.select({ orderNo: stocktakeOrder.orderNo })
        .from(stocktakeItem)
        .innerJoin(stocktakeOrder, eq(stocktakeItem.stocktakeId, stocktakeOrder.id))
        .where(and(
          eq(stocktakeItem.productId, body.productId),
          inArray(stocktakeOrder.status, ['counting', 'pending_confirm', 'pending_review']),
        ))
        .limit(1).all();
      if (activeOwner) throw new ConflictException(`商品已被未完成的盘点单 ${activeOwner.orderNo} 锁定`);
      const [item] = tx.insert(stocktakeItem).values({
        id: randomUUID(), stocktakeId: id, productId: p.id, productName: p.name, productCode: p.code,
        bookQuantity: p.currentStock ?? 0, actualQuantity: body.actualQuantity,
        differenceQuantity: body.actualQuantity == null ? null : body.actualQuantity - (p.currentStock ?? 0),
        reason: body.reason,
      }).returning().all();
      return item;
    }, { behavior: 'immediate' });
  }

  async removeItem(id: string, itemId: string) {
    return this.db.transaction((tx) => {
      const [order] = tx.select().from(stocktakeOrder).where(eq(stocktakeOrder.id, id)).all();
      if (!order || order.status !== 'counting') throw new ConflictException('盘点单不可修改');
      const [item] = tx.update(stocktakeItem).set({ reason: '本次未盘到', actualQuantity: null, differenceQuantity: null })
        .where(and(eq(stocktakeItem.id, itemId), eq(stocktakeItem.stocktakeId, id))).returning().all();
      if (!item) throw new NotFoundException('盘点明细不存在');
      return item;
    }, { behavior: 'immediate' });
  }

  async submit(id: string) {
    this.db.transaction((tx) => {
      const [order] = tx.select().from(stocktakeOrder).where(eq(stocktakeOrder.id, id)).all();
      if (!order || order.status !== 'counting') throw new ConflictException('盘点单状态不允许提交');
      const items = tx.select().from(stocktakeItem).where(eq(stocktakeItem.stocktakeId, id)).all();
      if (!items.length) throw new BadRequestException('盘点表不能为空');
      for (const item of items) {
        if (item.actualQuantity == null) {
          tx.update(stocktakeItem).set({ actualQuantity: item.bookQuantity, differenceQuantity: 0 }).where(eq(stocktakeItem.id, item.id)).run();
        }
      }
      const now = new Date().toISOString();
      const [updated] = tx.update(stocktakeOrder)
        .set({ status: 'pending_confirm', submittedAt: now, updatedAt: now })
        .where(and(eq(stocktakeOrder.id, id), eq(stocktakeOrder.status, 'counting'))).returning().all();
      if (!updated) throw new ConflictException('盘点单状态不允许提交');
    }, { behavior: 'immediate' });
    return this.get(id);
  }

  async confirm(id: string, userId: string) {
    this.db.transaction((tx) => {
      const [order] = tx.select().from(stocktakeOrder).where(eq(stocktakeOrder.id, id)).all();
      if (!order || order.status !== 'pending_confirm') throw new ConflictException('盘点单不在待确认状态');
      if (order.operatorId && order.operatorId !== userId) throw new ConflictException('只有指定经办人可以确认');
      const [updated] = tx.update(stocktakeOrder)
        .set({ status: 'pending_review', reviewedBy: userId, updatedAt: new Date().toISOString() })
        .where(and(eq(stocktakeOrder.id, id), eq(stocktakeOrder.status, 'pending_confirm'))).returning().all();
      if (!updated) throw new ConflictException('盘点单不在待确认状态');
    }, { behavior: 'immediate' });
    return this.get(id);
  }

  async approve(id: string, userId: string) {
    this.db.transaction((tx) => {
      const [order] = tx.select().from(stocktakeOrder).where(eq(stocktakeOrder.id, id)).all();
      if (order?.status === 'completed') return;
      if (!order || order.status !== 'pending_review') throw new ConflictException('盘点单不在待审核状态');
      if (order.reviewerId && order.reviewerId !== userId) throw new ConflictException('只有指定负责人可以审核');
      const items = tx.select().from(stocktakeItem).where(eq(stocktakeItem.stocktakeId, id)).all();
      if (items.some((item) => item.actualQuantity == null)) throw new BadRequestException('仍有盘点明细未录入实盘数量');
      const changedProducts: (typeof product.$inferSelect)[] = [];
      for (const item of items) {
        const actual = item.actualQuantity!;
        const diff = actual - item.bookQuantity;
        const [current] = tx.select().from(product).where(eq(product.id, item.productId)).all();
        if (!current || current.currentStock !== item.bookQuantity) {
          throw new ConflictException(`商品 ${item.productName || item.productId} 在盘点期间发生库存变化`);
        }
        if (diff !== 0) {
          tx.insert(stockAdjustment).values({
            id: randomUUID(), stocktakeId: id, productId: item.productId, warehouse: order.warehouse,
            beforeQuantity: item.bookQuantity, adjustmentQuantity: diff, afterQuantity: actual,
            reason: item.reason || '盘点调整', createdBy: userId,
          }).run();
          const [updated] = tx.update(product).set({ currentStock: actual, updatedAt: new Date().toISOString(), updatedBy: userId })
            .where(and(eq(product.id, item.productId), eq(product.currentStock, item.bookQuantity))).returning().all();
          if (!updated) throw new ConflictException(`商品 ${item.productName || item.productId} 库存已变化`);
          changedProducts.push(updated);
        }
      }
      const now = new Date().toISOString();
      this.refreshAlerts(tx, changedProducts, now);
      const [updated] = tx.update(stocktakeOrder)
        .set({ status: 'completed', reviewedBy: userId, reviewedAt: now, approvedAt: now, updatedAt: now })
        .where(and(eq(stocktakeOrder.id, id), eq(stocktakeOrder.status, 'pending_review'))).returning().all();
      if (!updated) throw new ConflictException('盘点单状态已变化');
    }, { behavior: 'immediate' });
    return this.get(id);
  }

  async cancel(id: string) {
    return this.db.transaction((tx) => {
      const [order] = tx.select().from(stocktakeOrder).where(eq(stocktakeOrder.id, id)).all();
      if (!order) throw new NotFoundException('盘点单不存在');
      if (order.status === 'cancelled') return order;
      if (!['counting', 'pending_confirm', 'pending_review'].includes(order.status)) throw new ConflictException('盘点单不可取消');
      const [updated] = tx.update(stocktakeOrder).set({ status: 'cancelled', updatedAt: new Date().toISOString() })
        .where(and(eq(stocktakeOrder.id, id), inArray(stocktakeOrder.status, ['counting', 'pending_confirm', 'pending_review'])))
        .returning().all();
      if (!updated) throw new ConflictException('盘点单状态已变化');
      return updated;
    }, { behavior: 'immediate' });
  }

  private refreshAlerts(tx: Parameters<Parameters<typeof this.db.transaction>[0]>[0], products: (typeof product.$inferSelect)[], now: string) {
    for (const item of products) {
      const low = (item.currentStock ?? 0) < (item.safetyStock ?? 0);
      const existing = tx.select().from(alertRecord)
        .where(and(eq(alertRecord.productId, item.id), inArray(alertRecord.alertType, ['emergency', 'low_stock', 'out_of_stock']), eq(alertRecord.isHandled, false))).all();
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
}
