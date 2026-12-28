import { OutboundTypeMap, inventoryColumns } from '@shared/api.interface';
import {
  Injectable,
  Inject,
  Logger,
  NotFoundException,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import { DRIZZLE_DATABASE, type PostgresJsDatabase } from '@lark-apaas/fullstack-nestjs-core';
import { outboundRecord, product, alertRecord, stocktakeItem, stocktakeOrder } from '@server/database/schema';
import { eq, desc, and, gte, lte, sql, count, inArray, like } from 'drizzle-orm';
import { randomUUID } from 'crypto';
import type {
  CreateOutboundRequest,
  UpdateOutboundRequest,
  OutboundListParams,
  OutboundRecord as IOutboundRecord,
  OutboundListResponse,
  OutboundItem,
} from '@shared/api.interface';
import { OrderNumberService } from '../order-number/order-number.service';

/** Escape LIKE/ILIKE wildcard characters in user input */
function escapeLikePattern(str: string): string {
  return str.replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_');
}

@Injectable()
export class OutboundService {
  private readonly logger = new Logger(OutboundService.name);

  constructor(
    @Inject(DRIZZLE_DATABASE) private readonly db: PostgresJsDatabase,
    private readonly orderNumberService: OrderNumberService,
  ) {}

  async create(data: CreateOutboundRequest, userId: string): Promise<IOutboundRecord> {
    try {
      const type = data.outType ?? data.outboundType ?? 'requisition';
      for (const value of [type, data.outboundType]) {
        if (value !== undefined && (!Object.hasOwn(OutboundTypeMap, value) || value !== type)) {
          throw new BadRequestException('出库类型须为报废、领用出库、盘点出库或调拨出库');
        }
      }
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
      if (locked.length) throw new ConflictException('商品正在盘点中，盘点完成前不能出库');

      for (const item of data.items) {
        if (!productMap.has(item.productId)) {
          throw new NotFoundException(`货品不存在: ${item.productId}`);
        }
      }

      const itemsWithName: OutboundItem[] = data.items.map(item => ({
        productId: item.productId,
        productName: productMap.get(item.productId)?.name || '',
        quantity: item.quantity,
        assetLedger: item.assetLedger,
      }));

      const totalQuantity = data.items.reduce((sum, item) => sum + item.quantity, 0);
      const firstItem = data.items[0];

      // 预生成记录ID，订单号生成在事务外（OrderNumberService 独立写 DB）
      const recordId = randomUUID();
      const orderNo = await this.orderNumberService.generateOrderNumber('outbound', recordId);

      const result = await this.db.transaction(async (tx) => {
        // 3b. 对每个 item 执行原子条件库存扣减
        const updatedProducts: (typeof product.$inferSelect)[] = [];
        for (const item of data.items) {
          const existingProduct = productMap.get(item.productId);
          const ledgerPatch = item.assetLedger || {};
          const today = new Date().toISOString().slice(0, 10).replaceAll('-', '');
          const nextLedger = {
            ...(existingProduct?.assetLedger || {}),
            ...ledgerPatch,
            [inventoryColumns[8]]: type === 'requisition' ? '领用出库' : type,
            [inventoryColumns[10]]: today,
            [inventoryColumns[2]]: String(item.quantity),
            '关联出库单号': orderNo,
          };
          const [updated] = await tx
            .update(product)
            .set({
              currentStock: sql`${product.currentStock} - ${item.quantity}`,
              assetLedger: nextLedger,
            })
            .where(
              and(
                eq(product.id, item.productId),
                gte(product.currentStock, item.quantity),
              ),
            )
            .returning();

          if (!updated) {
            const prodName = productMap.get(item.productId)?.name || item.productId;
            throw new ConflictException(
              `库存不足: ${prodName}，出库数量: ${item.quantity}`,
            );
          }
          updatedProducts.push(updated);
        }

        const finalStocks = new Map(updatedProducts.map(p => [p.id, p.currentStock!]));
        for (const item of itemsWithName) item.stockAfter = finalStocks.get(item.productId);
        const [record] = await tx
          .insert(outboundRecord)
          .values({
            id: recordId,
            productId: firstItem.productId,
            quantity: firstItem.quantity,
            operator: data.operator,
            warehouse: data.warehouse,
            remark: data.remark,
            orderNo,
            outType: type,
            outboundType: type,
            sourceWarehouse: data.sourceWarehouse || null,
            attachments: data.attachments || [],
            items: itemsWithName,
            createdBy: userId,
            updatedBy: userId,
          })
          .returning();

        // 3c. 预警处理：出库后库存低于安全线且无未处理预警则插入
        for (const p of updatedProducts) {
          if ((p.currentStock ?? 0) < (p.safetyStock ?? 0)) {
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
        outType: (result.record.outType as IOutboundRecord['outType']) || 'requisition',
        outboundType: result.record.outboundType || 'requisition',
        sourceWarehouse: result.record.sourceWarehouse || undefined,
        attachments: result.record.attachments || [],
        attachmentCount: (result.record.attachments || []).length,
        items: result.itemsWithName,
        itemCount: result.itemsWithName.length,
        totalQuantity: result.totalQuantity,
        createdAt: result.record.createdAt.toISOString(),
      };
    } catch (error) {
      this.logger.error('创建出库记录失败', error);
      throw error;
    }
  }

  async findAll(params: OutboundListParams): Promise<OutboundListResponse> {
    try {
      const { page = 1, pageSize = 20, productId, orderNo, outType, outboundType, keyword, startDate, endDate } = params;
      const offset = (page - 1) * pageSize;

      const conditions = [];
      if (productId) {
        conditions.push(
          sql`(
            ${outboundRecord.productId} = ${productId}
            OR EXISTS (
              SELECT 1 FROM jsonb_array_elements(${outboundRecord.items}) AS item
              WHERE item->>'productId' = ${productId}
            )
          )`
        );
      }
      if (orderNo) {
        const escaped = escapeLikePattern(orderNo);
        conditions.push(like(outboundRecord.orderNo, `%${escaped}%`));
      }
      if (keyword) {
        const escaped = escapeLikePattern(keyword);
        const kw = `%${escaped}%`;
        conditions.push(
          sql`(
            ${outboundRecord.orderNo} ILIKE ${kw}
            OR ${outboundRecord.operator} ILIKE ${kw}
            OR ${outboundRecord.warehouse} ILIKE ${kw}
            OR EXISTS (
              SELECT 1 FROM jsonb_array_elements(${outboundRecord.items}) AS item
              WHERE item->>'productName' ILIKE ${kw}
            )
          )`
        );
      }
      if (outType) {
        conditions.push(eq(outboundRecord.outType, outType));
      }
      if (params.outboundType) {
        conditions.push(eq(outboundRecord.outboundType, params.outboundType));
      }
      if (startDate) {
        conditions.push(gte(outboundRecord.createdAt, new Date(startDate)));
      }
      if (endDate) {
        conditions.push(lte(outboundRecord.createdAt, new Date(endDate)));
      }

      const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

      const [countResult] = await this.db
        .select({ count: count() })
        .from(outboundRecord)
        .where(whereClause || sql`TRUE`);

      const query = whereClause
        ? this.db.select().from(outboundRecord).where(whereClause)
        : this.db.select().from(outboundRecord);

      const records = await query
        .orderBy(desc(outboundRecord.createdAt))
        .limit(pageSize)
        .offset(offset);

      const allProductIds = new Set<string>();
      records.forEach(record => {
        const items = (record.items as OutboundItem[]) || [];
        items.forEach((item: OutboundItem) => allProductIds.add(item.productId));
      });
      records.forEach(record => allProductIds.add(record.productId));

      const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      const prodIds = Array.from(allProductIds).filter(id => UUID_REGEX.test(id));
      const prods = prodIds.length > 0
        ? await this.db.select().from(product).where(inArray(product.id, prodIds))
        : [];

      const prodMap = new Map(prods.map(p => [p.id, p]));

      const items: IOutboundRecord[] = records.map(record => {
        const recItems: OutboundItem[] = (record.items as OutboundItem[]) || [];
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
          outType: (record.outType as IOutboundRecord['outType']) || 'requisition',
          outboundType: record.outboundType || 'requisition',
          sourceWarehouse: record.sourceWarehouse || undefined,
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
      this.logger.error('获取出库记录列表失败', error);
      throw error;
    }
  }

  async findOne(id: string): Promise<IOutboundRecord & { product: typeof product.$inferSelect }> {
    try {
      const [record] = await this.db
        .select()
        .from(outboundRecord)
        .where(eq(outboundRecord.id, id));

      if (!record) {
        throw new NotFoundException('出库记录不存在');
      }

      const items: OutboundItem[] = (record.items as OutboundItem[]) || [];
      const firstItem = items[0] || { productId: record.productId };

      const UUID_REGEX_DETAIL = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      const firstProductId = UUID_REGEX_DETAIL.test(firstItem.productId) ? firstItem.productId : record.productId;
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
        productId: firstProductId,
        productName: productData.name,
        quantity: record.quantity,
        operator: record.operator,
        warehouse: record.warehouse || undefined,
        remark: record.remark || undefined,
        orderNo: record.orderNo || undefined,
        outType: (record.outType as IOutboundRecord['outType']) || 'requisition',
        outboundType: record.outboundType || 'requisition',
        sourceWarehouse: record.sourceWarehouse || undefined,
        attachments: record.attachments || [],
        attachmentCount: (record.attachments || []).length,
        items: items,
        itemCount: items.length,
        totalQuantity: items.reduce((sum, item) => sum + (item.quantity || 0), 0),
        createdAt: record.createdAt.toISOString(),
        product: productData,
      };
    } catch (error) {
      this.logger.error('获取出库记录详情失败', error);
      throw error;
    }
  }

  async update(id: string, data: UpdateOutboundRequest, userId?: string): Promise<IOutboundRecord> {
    try {
      if (data.quantity !== undefined && (!Number.isSafeInteger(data.quantity) || data.quantity <= 0)) {
        throw new BadRequestException('数量必须是正整数');
      }

      const [existing] = await this.db
        .select()
        .from(outboundRecord)
        .where(eq(outboundRecord.id, id));

      if (!existing) {
        throw new NotFoundException('出库记录不存在');
      }

      const oldItems: OutboundItem[] = (existing.items as OutboundItem[]) || [];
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
      // 出库：数量增加 → 多扣库存；数量减少 → 库存回加
      const stockDiff = -quantityDiff;

      const result = await this.db.transaction(async (tx) => {
        const updateData: Partial<typeof outboundRecord.$inferInsert> = {};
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

        // 同步调整 product.current_stock
        let updatedProduct: (typeof product.$inferSelect) | null = null;
        if (data.quantity !== undefined && quantityDiff !== 0) {
          if (stockDiff < 0) {
            // 出库数量增加 → 额外扣减库存，用原子条件更新防止超卖
            const deductQty = Math.abs(stockDiff);
            const [updated] = await tx
              .update(product)
              .set({
                currentStock: sql`${product.currentStock} - ${deductQty}`,
              })
              .where(
                and(
                  eq(product.id, oldFirstItem.productId),
                  gte(product.currentStock, deductQty),
                ),
              )
              .returning();

            if (!updated) {
              throw new ConflictException(
                `库存不足，无法增加出库数量，差额: ${deductQty}`,
              );
            }
            updatedProduct = updated;
          } else {
            // 出库数量减少 → 库存回加，无需校验
            const [updated] = await tx
              .update(product)
              .set({
                currentStock: sql`${product.currentStock} + ${stockDiff}`,
              })
              .where(eq(product.id, oldFirstItem.productId))
              .returning();
            updatedProduct = updated || null;
          }
        }

        if (updatedProduct && updateData.items) {
          (updateData.items as OutboundItem[])[0].stockAfter = updatedProduct.currentStock!;
        }
        const [record] = await tx
          .update(outboundRecord)
          .set(updateData)
          .where(eq(outboundRecord.id, id))
          .returning();

        // 预警处理
        if (updatedProduct) {
          if ((updatedProduct.currentStock ?? 0) < (updatedProduct.safetyStock ?? 0)) {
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
          } else {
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
          }
        }

        const items: OutboundItem[] = (record.items as OutboundItem[]) || [];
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
        outType: (result.record.outType as IOutboundRecord['outType']) || 'requisition',
        outboundType: result.record.outboundType || 'requisition',
        sourceWarehouse: result.record.sourceWarehouse || undefined,
        attachments: result.record.attachments || [],
        attachmentCount: (result.record.attachments || []).length,
        items: result.items,
        itemCount: result.items.length,
        totalQuantity: result.items.reduce((sum, item) => sum + (item.quantity || 0), 0),
        createdAt: result.record.createdAt.toISOString(),
      };
    } catch (error) {
      this.logger.error('更新出库记录失败', error);
      throw error;
    }
  }

  async remove(id: string): Promise<void> {
    try {
      const [existing] = await this.db
        .select()
        .from(outboundRecord)
        .where(eq(outboundRecord.id, id));

      if (!existing) {
        throw new NotFoundException('出库记录不存在');
      }

      const oldItems: OutboundItem[] = (existing.items as OutboundItem[]) || [];

      await this.db.transaction(async (tx) => {
        // 删除记录
        await tx.delete(outboundRecord).where(eq(outboundRecord.id, id));

        // 反向调整库存：删除出库 → 增加库存
        const updatedProducts: (typeof product.$inferSelect)[] = [];
        for (const item of oldItems) {
          const [updated] = await tx
            .update(product)
            .set({
              currentStock: sql`${product.currentStock} + ${item.quantity}`,
            })
            .where(eq(product.id, item.productId))
            .returning();
          if (updated) updatedProducts.push(updated);
        }

        // 预警处理
        for (const p of updatedProducts) {
          if ((p.currentStock ?? 0) >= (p.safetyStock ?? 0)) {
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
          } else {
            // 库存仍低于安全线，检查是否需要新建预警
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
          }
        }
      });
    } catch (error) {
      this.logger.error('删除出库记录失败', error);
      throw error;
    }
  }
}
