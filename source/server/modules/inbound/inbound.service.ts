import {
  Injectable,
  Inject,
  Logger,
  NotFoundException,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import { DRIZZLE_DATABASE, type PostgresJsDatabase } from '@lark-apaas/fullstack-nestjs-core';
import { inboundRecord, product, alertRecord, stocktakeItem, stocktakeOrder } from '@server/database/schema';
import { eq, desc, and, gte, lte, sql, count, inArray, like } from 'drizzle-orm';
import { randomUUID } from 'crypto';
import type {
  CreateInboundRequest,
  UpdateInboundRequest,
  InboundListParams,
  InboundRecord as IInboundRecord,
  InboundListResponse,
  InboundItem,
} from '@shared/api.interface';
import { inventoryColumns } from '@shared/api.interface';
import { OrderNumberService } from '../order-number/order-number.service';

/** Escape LIKE/ILIKE wildcard characters in user input */
function escapeLikePattern(str: string): string {
  return str.replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_');
}

@Injectable()
export class InboundService {
  private readonly logger = new Logger(InboundService.name);

  constructor(
    @Inject(DRIZZLE_DATABASE) private readonly db: PostgresJsDatabase,
    private readonly orderNumberService: OrderNumberService,
  ) {}

  async create(data: CreateInboundRequest, userId: string): Promise<IInboundRecord> {
    try {
      if (!data.items || data.items.length === 0) {
        throw new BadRequestException('请至少选择一个货品');
      }

      if (data.items.some(item => !Number.isSafeInteger(item?.quantity) || item.quantity <= 0)) {
        throw new BadRequestException('每项出入库数量必须是正整数');
      }

      const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      const productIds = data.items.map(item => item.productId).filter(id => UUID_REGEX.test(id));
      const products = productIds.length > 0
        ? await this.db
            .select()
            .from(product)
            .where(inArray(product.id, productIds))
        : [];

      const productMap = new Map(products.map(p => [p.id, p]));

      const locked = productIds.length ? await this.db.select({ productId: stocktakeItem.productId })
        .from(stocktakeItem).innerJoin(stocktakeOrder, eq(stocktakeItem.stocktakeId, stocktakeOrder.id))
        .where(and(inArray(stocktakeItem.productId, productIds), eq(stocktakeOrder.status, 'counting'))) : [];
      if (locked.length) throw new ConflictException('商品正在盘点中，盘点完成前不能入库');

      for (const item of data.items) {
        if (!productMap.has(item.productId)) {
          throw new NotFoundException(`货品不存在: ${item.productId}`);
        }
      }

      const itemsWithName: InboundItem[] = data.items.map(item => ({
        ...item,
        productId: item.productId,
        productName: productMap.get(item.productId)?.name || '',
        quantity: item.quantity,
      }));

      const totalQuantity = data.items.reduce((sum, item) => sum + item.quantity, 0);
      const firstItem = data.items[0];

      // 预生成记录ID，订单号生成在事务外（OrderNumberService 独立写 DB）
      const recordId = randomUUID();
      const orderNo = await this.orderNumberService.generateOrderNumber('inbound', recordId);

      const result = await this.db.transaction(async (tx) => {
        // 3a. 插入入库记录（带真实 orderNo）
        const [record] = await tx
          .insert(inboundRecord)
          .values({
            id: recordId,
            productId: firstItem.productId,
            quantity: firstItem.quantity,
            operator: data.operator,
            warehouse: data.warehouse,
            remark: data.remark,
            orderNo,
            inType: data.inType || 'tear_order',
            attachments: data.attachments || [],
            items: itemsWithName,
            createdBy: userId,
            updatedBy: userId,
          })
          .returning();

        // 3b. 对每个 item 执行原子库存增加
        const updatedProducts: (typeof product.$inferSelect)[] = [];
        for (const item of data.items) {
          const currentProduct = productMap.get(item.productId) as typeof product.$inferSelect | undefined;
          const nextLedger = data.inType === 'return'
            ? {
                ...(currentProduct?.assetLedger || {}),
                [inventoryColumns[12]]: '在库',
                [inventoryColumns[13]]: '',
                [inventoryColumns[14]]: '',
                [inventoryColumns[11]]: new Date().toISOString().slice(0, 10).replaceAll('-', ''),
              }
            : undefined;
          const [updated] = await tx
            .update(product)
            .set({
              currentStock: sql`${product.currentStock} + ${item.quantity}`,
              ...(nextLedger ? { assetLedger: nextLedger } : {}),
            })
            .where(eq(product.id, item.productId))
            .returning();
          if (updated) updatedProducts.push(updated);
        }

        // 3c. 预警处理：入库后库存恢复安全线则标记已处理
        for (const p of updatedProducts) {
          if ((p.currentStock ?? 0) >= (p.safetyStock ?? 0)) {
            await tx
              .update(alertRecord)
              .set({ isHandled: true, handledAt: new Date() })
              .where(
                and(
                  eq(alertRecord.productId, p.id),
                  eq(alertRecord.alertType, 'emergency'),
                  eq(alertRecord.isHandled, false),
                ),
              );
          }
        }

        return { record, productMap, firstItem, itemsWithName, totalQuantity };
      });

      return {
        id: result.record.id,
        productId: result.record.productId,
        productName: result.productMap.get(result.firstItem.productId)?.name || '',
        quantity: result.record.quantity,
        operator: result.record.operator,
        warehouse: result.record.warehouse || undefined,
        remark: result.record.remark || undefined,
        orderNo: result.record.orderNo || undefined,
        inType: result.record.inType as IInboundRecord['inType'] || 'tear_order',
        attachments: result.record.attachments || [],
        attachmentCount: (result.record.attachments || []).length,
        items: result.itemsWithName,
        itemCount: result.itemsWithName.length,
        totalQuantity: result.totalQuantity,
        createdAt: result.record.createdAt.toISOString(),
      };
    } catch (error) {
      this.logger.error('创建入库记录失败', error);
      throw error;
    }
  }

  async findAll(params: InboundListParams): Promise<InboundListResponse> {
    try {
      const { page = 1, pageSize = 20, productId, orderNo, inType, keyword, startDate, endDate } = params;
      const offset = (page - 1) * pageSize;

      const conditions = [];
      if (productId) {
        conditions.push(
          sql`(
            ${inboundRecord.productId} = ${productId}
            OR EXISTS (
              SELECT 1 FROM jsonb_array_elements(${inboundRecord.items}) AS item
              WHERE item->>'productId' = ${productId}
            )
          )`
        );
      }
      if (orderNo) {
        const escaped = escapeLikePattern(orderNo);
        conditions.push(like(inboundRecord.orderNo, `%${escaped}%`));
      }
      if (keyword) {
        const escaped = escapeLikePattern(keyword);
        const kw = `%${escaped}%`;
        conditions.push(
          sql`(
            ${inboundRecord.orderNo} ILIKE ${kw}
            OR ${inboundRecord.operator} ILIKE ${kw}
            OR ${inboundRecord.warehouse} ILIKE ${kw}
            OR EXISTS (
              SELECT 1 FROM jsonb_array_elements(${inboundRecord.items}) AS item
              WHERE item->>'productName' ILIKE ${kw}
            )
          )`
        );
      }
      if (inType) {
        conditions.push(eq(inboundRecord.inType, inType));
      }
      if (startDate) {
        conditions.push(gte(inboundRecord.createdAt, new Date(startDate)));
      }
      if (endDate) {
        conditions.push(lte(inboundRecord.createdAt, new Date(endDate)));
      }

      const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

      const query = whereClause
        ? this.db.select().from(inboundRecord).where(whereClause)
        : this.db.select().from(inboundRecord);

      const [countResult] = await this.db
        .select({ count: count() })
        .from(inboundRecord)
        .where(whereClause || sql`TRUE`);

      const records = await query
        .orderBy(desc(inboundRecord.createdAt))
        .limit(pageSize)
        .offset(offset);

      const allProductIds = new Set<string>();
      records.forEach(record => {
        const items = (record.items as InboundItem[]) || [];
        items.forEach((item: InboundItem) => allProductIds.add(item.productId));
      });
      records.forEach(record => allProductIds.add(record.productId));

      const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      const prodIds = Array.from(allProductIds).filter(id => UUID_REGEX.test(id));
      const prods = prodIds.length > 0
        ? await this.db.select().from(product).where(inArray(product.id, prodIds))
        : [];

      const prodMap = new Map(prods.map(p => [p.id, p]));

      const items: IInboundRecord[] = records.map(record => {
        const recItems: InboundItem[] = (record.items as InboundItem[]) || [];
        const firstItem = recItems[0] || { productId: record.productId, quantity: record.quantity };
        const firstProduct = prodMap.get(firstItem.productId);

        const totalQty = recItems.reduce((sum, item) => sum + (item.quantity || 0), 0);

        return {
          id: record.id,
          productId: firstItem.productId,
          productName: firstProduct?.name || recItems[0]?.productName || '未知货品',
          quantity: record.quantity,
          operator: record.operator,
          warehouse: record.warehouse || undefined,
          remark: record.remark || undefined,
          orderNo: record.orderNo || undefined,
          inType: record.inType as IInboundRecord['inType'] || 'tear_order',
          attachments: record.attachments || [],
          attachmentCount: (record.attachments || []).length,
          items: recItems,
          itemCount: recItems.length,
          totalQuantity: totalQty,
          createdAt: record.createdAt.toISOString(),
        };
      });

      return {
        items,
        total: Number(countResult.count),
        page,
        pageSize,
      };
    } catch (error) {
      this.logger.error('获取入库记录列表失败', error);
      throw error;
    }
  }

  async findOne(id: string): Promise<IInboundRecord & { product: typeof product.$inferSelect }> {
    try {
      const [record] = await this.db
        .select()
        .from(inboundRecord)
        .where(eq(inboundRecord.id, id));

      if (!record) {
        throw new NotFoundException('入库记录不存在');
      }

      const items: InboundItem[] = (record.items as InboundItem[]) || [];
      const firstItem = items[0] || { productId: record.productId };

      const UUID_REGEX_DETAIL = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      const firstProductId = UUID_REGEX_DETAIL.test(firstItem.productId) ? firstItem.productId : '';
      const [productData] = firstProductId
        ? await this.db
            .select()
            .from(product)
            .where(eq(product.id, firstProductId))
        : [null];

      if (!productData) {
        throw new NotFoundException('关联货品不存在');
      }

      const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      const productIds = items.map(i => i.productId).filter(id => UUID_REGEX.test(id));
      const allProducts = productIds.length > 0
        ? await this.db.select().from(product).where(inArray(product.id, productIds))
        : [];

      return {
        id: record.id,
        productId: firstItem.productId,
        productName: productData.name,
        quantity: record.quantity,
        operator: record.operator,
        warehouse: record.warehouse || undefined,
        remark: record.remark || undefined,
        orderNo: record.orderNo || undefined,
        inType: record.inType as IInboundRecord['inType'] || 'tear_order',
        attachments: record.attachments || [],
        attachmentCount: (record.attachments || []).length,
        items: items,
        itemCount: items.length,
        totalQuantity: items.reduce((sum, item) => sum + (item.quantity || 0), 0),
        createdAt: record.createdAt.toISOString(),
        product: productData,
      };
    } catch (error) {
      this.logger.error('获取入库记录详情失败', error);
      throw error;
    }
  }

  async update(id: string, data: UpdateInboundRequest, userId?: string): Promise<IInboundRecord> {
    try {
      if (data.quantity !== undefined && (!Number.isSafeInteger(data.quantity) || data.quantity <= 0)) {
        throw new BadRequestException('数量必须是正整数');
      }

      const [existing] = await this.db
        .select()
        .from(inboundRecord)
        .where(eq(inboundRecord.id, id));

      if (!existing) {
        throw new NotFoundException('入库记录不存在');
      }

      const oldItems: InboundItem[] = (existing.items as InboundItem[]) || [];
      const oldFirstItem = oldItems[0] || {
        productId: existing.productId,
        quantity: existing.quantity,
      };
      const oldQuantity = oldFirstItem.quantity ?? 0;

      // 多货品单据不允许只改 quantity 字段（会只更新第一个货品库存，造成数据不一致）
      if (data.quantity !== undefined && oldItems.length > 1) {
        throw new BadRequestException(
          '多货品单据暂不支持编辑数量，请删除后重新创建',
        );
      }

      // 计算数量差（仅单货品模式下有效）
      const newQuantity = data.quantity !== undefined ? data.quantity : oldQuantity;
      const quantityDiff = newQuantity - oldQuantity;

      const result = await this.db.transaction(async (tx) => {
        const updateData: Partial<typeof inboundRecord.$inferInsert> = {};
        if (data.quantity !== undefined) {
          updateData.quantity = data.quantity;
          // 同步更新 items 数组中第一个 item 的 quantity
          const newItems = oldItems.map((it, idx) =>
            idx === 0 ? { ...it, quantity: data.quantity! } : it,
          );
          if (newItems.length === 0) {
            newItems.push({ productId: existing.productId, quantity: data.quantity });
          }
          updateData.items = newItems;
        }
        if (data.operator !== undefined) updateData.operator = data.operator;
        if (data.attachments !== undefined) updateData.attachments = data.attachments;
        if (userId !== undefined) updateData.updatedBy = userId;

        const [record] = await tx
          .update(inboundRecord)
          .set(updateData)
          .where(eq(inboundRecord.id, id))
          .returning();

        // 同步调整 product.current_stock（入库数量增加 → 库存增加，减少 → 库存减少）
        let updatedProduct: (typeof product.$inferSelect) | null = null;
        if (data.quantity !== undefined && quantityDiff !== 0) {
          if (quantityDiff > 0) {
            // 入库数量增加，库存增加
            const [updated] = await tx
              .update(product)
              .set({
                currentStock: sql`${product.currentStock} + ${quantityDiff}`,
              })
              .where(eq(product.id, oldFirstItem.productId))
              .returning();
            updatedProduct = updated || null;
          } else {
            // 历史单据只能撤回仍然可用的库存。
            const [updated] = await tx.update(product)
              .set({currentStock: sql`${product.currentStock} + ${quantityDiff}`})
              .where(and(eq(product.id, oldFirstItem.productId), gte(product.currentStock, -quantityDiff)))
              .returning();
            if (!updated) throw new ConflictException('库存不足，无法减少入库数量');
            updatedProduct = updated || null;
          }
        }

        // 预警处理
        if (updatedProduct) {
          if ((updatedProduct.currentStock ?? 0) >= (updatedProduct.safetyStock ?? 0)) {
            // 库存恢复安全线，标记预警已处理
            await tx
              .update(alertRecord)
              .set({ isHandled: true, handledAt: new Date() })
              .where(
                and(
                  eq(alertRecord.productId, updatedProduct.id),
                  eq(alertRecord.alertType, 'emergency'),
                  eq(alertRecord.isHandled, false),
                ),
              );
          } else {
            // 库存低于安全线，检查是否需要新建预警
            const existingAlerts = await tx
              .select()
              .from(alertRecord)
              .where(
                and(
                  eq(alertRecord.productId, updatedProduct.id),
                  eq(alertRecord.alertType, 'emergency'),
                  eq(alertRecord.isHandled, false),
                ),
              );
            if (existingAlerts.length === 0) {
              await tx.insert(alertRecord).values({
                productId: updatedProduct.id,
                productName: updatedProduct.name,
                alertType: 'emergency',
                currentStock: updatedProduct.currentStock ?? 0,
                safetyStock: updatedProduct.safetyStock ?? 0,
                shortAmount: (updatedProduct.safetyStock ?? 0) - (updatedProduct.currentStock ?? 0),
              });
            }
          }
        }

        const items: InboundItem[] = (record.items as InboundItem[]) || [];
        const firstItem = items[0] || { productId: record.productId, quantity: record.quantity };
        const [prodData] = await tx
          .select()
          .from(product)
          .where(eq(product.id, firstItem.productId));

        return { record, items, firstItem, prodData };
      });

      return {
        id: result.record.id,
        productId: result.firstItem.productId,
        productName: result.prodData?.name || result.items[0]?.productName || '未知货品',
        quantity: result.record.quantity,
        operator: result.record.operator,
        warehouse: result.record.warehouse || undefined,
        remark: result.record.remark || undefined,
        orderNo: result.record.orderNo || undefined,
        inType: result.record.inType as IInboundRecord['inType'] || 'tear_order',
        attachments: result.record.attachments || [],
        attachmentCount: (result.record.attachments || []).length,
        items: result.items,
        itemCount: result.items.length,
        totalQuantity: result.items.reduce((sum, item) => sum + (item.quantity || 0), 0),
        createdAt: result.record.createdAt.toISOString(),
      };
    } catch (error) {
      this.logger.error('更新入库记录失败', error);
      throw error;
    }
  }

  async remove(id: string): Promise<void> {
    try {
      const [existing] = await this.db
        .select()
        .from(inboundRecord)
        .where(eq(inboundRecord.id, id));

      if (!existing) {
        throw new NotFoundException('入库记录不存在');
      }

      const oldItems: InboundItem[] = (existing.items as InboundItem[]) || [];

      await this.db.transaction(async (tx) => {
        // 删除记录
        await tx.delete(inboundRecord).where(eq(inboundRecord.id, id));

        // 反向调整库存：删除入库 → 扣减库存
        const updatedProducts: (typeof product.$inferSelect)[] = [];
        for (const item of oldItems) {
          const [updated] = await tx
            .update(product)
            .set({
              currentStock: sql`${product.currentStock} - ${item.quantity}`,
            })
            .where(and(eq(product.id, item.productId), gte(product.currentStock, item.quantity)))
            .returning();
          if (!updated) throw new ConflictException('库存不足，无法撤销入库单');
          updatedProducts.push(updated);
        }

        // 预警处理
        for (const p of updatedProducts) {
          if ((p.currentStock ?? 0) < (p.safetyStock ?? 0)) {
            // 库存低于安全线，检查是否需要新建预警
            const existingAlerts = await tx
              .select()
              .from(alertRecord)
              .where(
                and(
                  eq(alertRecord.productId, p.id),
                  eq(alertRecord.alertType, 'emergency'),
                  eq(alertRecord.isHandled, false),
                ),
              );
            if (existingAlerts.length === 0) {
              await tx.insert(alertRecord).values({
                productId: p.id,
                productName: p.name,
                alertType: 'emergency',
                currentStock: p.currentStock ?? 0,
                safetyStock: p.safetyStock ?? 0,
                shortAmount: (p.safetyStock ?? 0) - (p.currentStock ?? 0),
              });
            }
          } else {
            // 库存恢复安全线，标记预警已处理
            await tx
              .update(alertRecord)
              .set({ isHandled: true, handledAt: new Date() })
              .where(
                and(
                  eq(alertRecord.productId, p.id),
                  eq(alertRecord.alertType, 'emergency'),
                  eq(alertRecord.isHandled, false),
                ),
              );
          }
        }
      });
    } catch (error) {
      this.logger.error('删除入库记录失败', error);
      throw error;
    }
  }

  private async checkAndResolveAlert(productId: string): Promise<void> {
    const [productData] = await this.db
      .select()
      .from(product)
      .where(eq(product.id, productId));

    if (!productData) return;

    if ((productData.currentStock || 0) >= (productData.safetyStock || 0)) {
      await this.db
        .update(alertRecord)
        .set({ isHandled: true, handledAt: new Date() })
        .where(
          and(
            eq(alertRecord.productId, productId),
            eq(alertRecord.alertType, 'emergency'),
            eq(alertRecord.isHandled, false),
          ),
        );
    }
  }
}
