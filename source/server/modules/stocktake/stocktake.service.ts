import { BadRequestException, ConflictException, Injectable, NotFoundException, Inject } from '@nestjs/common';
import { DRIZZLE_DATABASE, type PostgresJsDatabase } from '@lark-apaas/fullstack-nestjs-core';
import { stocktakeOrder, stocktakeItem, stockAdjustment, product } from '@server/database/schema';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { randomUUID } from 'crypto';

@Injectable()
export class StocktakeService {
  constructor(@Inject(DRIZZLE_DATABASE) private readonly db: PostgresJsDatabase) {}

  list() { return this.db.select().from(stocktakeOrder).orderBy(desc(stocktakeOrder.createdAt)); }

  async get(id: string) {
    const [order] = await this.db.select().from(stocktakeOrder).where(eq(stocktakeOrder.id, id));
    if (!order) throw new NotFoundException('盘点单不存在');
    const items = await this.db.select().from(stocktakeItem).where(eq(stocktakeItem.stocktakeId, id));
    return { ...order, items };
  }

  async create(body: { productIds?: string[]; warehouse?: string; remark?: string; operatorId?: string; reviewerId?: string }, userId: string, operatorId: string, reviewerId: string) {
    const products = body.productIds?.length
      ? await this.db.select().from(product).where(inArray(product.id, body.productIds))
      : await this.db.select().from(product).orderBy(desc(product.createdAt));
    if (!products.length) throw new BadRequestException('没有可盘点的商品');
    const ids = products.map(p => p.id);
    const locked = await this.db.select({ productId: stocktakeItem.productId })
      .from(stocktakeItem).innerJoin(stocktakeOrder, eq(stocktakeItem.stocktakeId, stocktakeOrder.id))
      .where(and(inArray(stocktakeItem.productId, ids), eq(stocktakeOrder.status, 'counting')));
    if (locked.length) throw new ConflictException('部分商品已被其他盘点单锁定');
    const id = randomUUID();
    const order = await this.db.transaction(async tx => {
      const [created] = await tx.insert(stocktakeOrder).values({ id, orderNo: `PD${Date.now()}`, warehouse: body.warehouse, remark: body.remark, status: 'counting', createdBy: userId, operatorId, reviewerId }).returning();
      await tx.insert(stocktakeItem).values(products.map(p => ({ id: randomUUID(), stocktakeId: id, productId: p.id, productName: p.name, productCode: p.code, bookQuantity: p.currentStock ?? 0, actualQuantity: p.currentStock ?? 0, differenceQuantity: 0 })));
      return created;
    });
    return this.get(order.id);
  }

  async updateItem(id: string, itemId: string, body: { actualQuantity: number; reason?: string }) {
    if (!Number.isInteger(body.actualQuantity) || body.actualQuantity < 0) throw new BadRequestException('实盘数量必须是非负整数');
    const [order] = await this.db.select().from(stocktakeOrder).where(eq(stocktakeOrder.id, id));
    if (!order || order.status !== 'counting') throw new ConflictException('盘点单不可修改');
    const [item] = await this.db.select().from(stocktakeItem).where(and(eq(stocktakeItem.id, itemId), eq(stocktakeItem.stocktakeId, id)));
    if (!item) throw new NotFoundException('盘点明细不存在');
    const [updated] = await this.db.update(stocktakeItem).set({ actualQuantity: body.actualQuantity, differenceQuantity: body.actualQuantity - item.bookQuantity, reason: body.reason }).where(eq(stocktakeItem.id, itemId)).returning();
    return updated;
  }

  async addItem(id: string, body: { productId: string; actualQuantity?: number; reason?: string }) {
    const [order] = await this.db.select().from(stocktakeOrder).where(eq(stocktakeOrder.id, id));
    if (!order || order.status !== 'counting') throw new ConflictException('盘点单不可修改');
    const [p] = await this.db.select().from(product).where(eq(product.id, body.productId));
    if (!p) throw new NotFoundException('商品不存在');
    const [existing] = await this.db.select().from(stocktakeItem).where(and(eq(stocktakeItem.stocktakeId, id), eq(stocktakeItem.productId, body.productId)));
    if (existing) throw new ConflictException('该商品已在盘点表中');
    const [item] = await this.db.insert(stocktakeItem).values({ id: randomUUID(), stocktakeId: id, productId: p.id, productName: p.name, productCode: p.code, bookQuantity: 0, actualQuantity: body.actualQuantity, differenceQuantity: body.actualQuantity == null ? null : body.actualQuantity, reason: body.reason }).returning();
    return item;
  }

  async removeItem(id: string, itemId: string) {
    const [order] = await this.db.select().from(stocktakeOrder).where(eq(stocktakeOrder.id, id));
    if (!order || order.status !== 'counting') throw new ConflictException('盘点单不可修改');
    const [item] = await this.db.update(stocktakeItem).set({ reason: '本次未盘到', actualQuantity: null, differenceQuantity: null }).where(and(eq(stocktakeItem.id, itemId), eq(stocktakeItem.stocktakeId, id))).returning();
    if (!item) throw new NotFoundException('盘点明细不存在');
    return item;
  }

  async submit(id: string) {
    const items = await this.db.select().from(stocktakeItem).where(eq(stocktakeItem.stocktakeId, id));
    if (!items.length) throw new BadRequestException('盘点表不能为空');
    const missingItems = items.filter(item => item.actualQuantity === null || item.actualQuantity === undefined);
    if (missingItems.length) {
      await this.db.transaction(async tx => {
        for (const item of missingItems) {
          await tx.update(stocktakeItem).set({ actualQuantity: item.bookQuantity, differenceQuantity: 0 }).where(eq(stocktakeItem.id, item.id));
        }
      });
    }
    const [updated] = await this.db.update(stocktakeOrder).set({ status: 'pending_confirm', submittedAt: new Date(), updatedAt: new Date() }).where(and(eq(stocktakeOrder.id, id), eq(stocktakeOrder.status, 'counting'))).returning();
    if (!updated) throw new ConflictException('盘点单状态不允许提交');
    return this.get(id);
  }

  async confirm(id: string, userId: string) {
    const [order] = await this.db.select().from(stocktakeOrder).where(eq(stocktakeOrder.id, id));
    if (!order || order.status !== 'pending_confirm') throw new ConflictException('盘点单不在待确认状态');
    if (order.operatorId && order.operatorId !== userId) throw new ConflictException('只有指定经办人可以确认');
    const [updated] = await this.db.update(stocktakeOrder).set({ status: 'pending_review', reviewedBy: userId, updatedAt: new Date() }).where(eq(stocktakeOrder.id, id)).returning();
    if (!updated) throw new ConflictException('盘点单不在待确认状态');
    return this.get(id);
  }

  async approve(id: string, userId: string) {
    const result = await this.db.transaction(async tx => {
      const [order] = await tx.select().from(stocktakeOrder).where(eq(stocktakeOrder.id, id));
      if (!order || !['pending_review', 'approved'].includes(order.status)) throw new ConflictException('盘点单不在待审核状态');
      if (order.reviewerId && order.reviewerId !== userId) throw new ConflictException('只有指定负责人可以审核');
      const items = await tx.select().from(stocktakeItem).where(eq(stocktakeItem.stocktakeId, id));
      if (items.some(i => i.actualQuantity === null)) throw new BadRequestException('仍有盘点明细未录入实盘数量');
      for (const item of items) {
        if (item.actualQuantity === null) continue;
        const diff = item.actualQuantity! - item.bookQuantity;
        const [current] = await tx.select().from(product).where(eq(product.id, item.productId));
        if (!current || current.currentStock !== item.bookQuantity) throw new ConflictException(`商品 ${item.productName || item.productId} 在盘点期间发生库存变化`);
        if (diff !== 0) {
          await tx.insert(stockAdjustment).values({ id: randomUUID(), stocktakeId: id, productId: item.productId, warehouse: order.warehouse, beforeQuantity: item.bookQuantity, adjustmentQuantity: diff, afterQuantity: item.actualQuantity!, reason: item.reason || '盘点调整', createdBy: userId });
          await tx.update(product).set({ currentStock: item.actualQuantity! }).where(eq(product.id, item.productId));
        }
      }
      const now = new Date();
      const [updated] = await tx.update(stocktakeOrder).set({ status: 'completed', reviewedBy: userId, reviewedAt: now, approvedAt: now, updatedAt: now }).where(eq(stocktakeOrder.id, id)).returning();
      return updated;
    });
    return this.get(result.id);
  }

  async cancel(id: string) {
    const [updated] = await this.db.update(stocktakeOrder).set({ status: 'cancelled', updatedAt: new Date() }).where(and(eq(stocktakeOrder.id, id), inArray(stocktakeOrder.status, ['counting', 'pending_confirm', 'pending_review']))).returning();
    if (!updated) throw new ConflictException('盘点单不可取消');
    return updated;
  }
}
