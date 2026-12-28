import { Injectable, Logger, Inject, BadRequestException, NotFoundException, ConflictException } from '@nestjs/common';
import { DRIZZLE_DATABASE, type PostgresJsDatabase } from '@lark-apaas/fullstack-nestjs-core';
import { product, outboundRecord, inboundRecord, warehouse, systemConfig, alertRecord } from '@server/database/schema';
import { eq, desc, and, or, like, sql, count, gte, asc } from 'drizzle-orm';
import type {
  CreateProductRequest,
  UpdateProductRequest,
  ProductListParams,
  Product,
  ProductListResponse,
  SellableStatus,
  ProductWarehouseStockResponse,
  ProductWarehouseStock,
  SellableDaysThresholdConfig,
} from '@shared/api.interface';

/** Escape LIKE/ILIKE wildcard characters in user input */
function escapeLikePattern(str: string): string {
  return str.replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_');
}

@Injectable()
export class ProductService {
  private readonly logger = new Logger(ProductService.name);

  constructor(
    @Inject(DRIZZLE_DATABASE) private readonly db: PostgresJsDatabase,
  ) {}

  /**
   * 根据当前库存数量计算状态
   */
  private calculateSellableStatus(currentStock: number, config: SellableDaysThresholdConfig): SellableStatus {
    if (currentStock <= config.emergencyDays) {
      return 'emergency';
    } else if (currentStock <= config.safeDays) {
      return 'safe';
    } else if (currentStock <= config.overstockDays) {
      return 'normal';
    } else {
      return 'overstock';
    }
  }

  /**
   * 获取预警阈值配置
   */
  async getThresholdConfig(): Promise<SellableDaysThresholdConfig> {
    const configs = await this.db.select().from(systemConfig);
    
    const config: SellableDaysThresholdConfig = {
      emergencyDays: 50,
      safeDays: 55,
      overstockDays: 90,
    };
    
    for (const item of configs) {
      if (item.configKey === 'emergency_days') {
        config.emergencyDays = parseInt(item.configValue, 10) || 50;
      } else if (item.configKey === 'safe_days') {
        config.safeDays = parseInt(item.configValue, 10) || 55;
      } else if (item.configKey === 'overstock_days') {
        config.overstockDays = parseInt(item.configValue, 10) || 90;
      }
    }
    
    return config;
  }

  async create(data: CreateProductRequest, userId: string): Promise<Product> {
    try {
      if (data.currentStock !== undefined && (!Number.isSafeInteger(data.currentStock) || data.currentStock < 0)) {
        throw new BadRequestException('当前库存必须是非负整数');
      }

      const [existing] = await this.db
        .select()
        .from(product)
        .where(eq(product.code, data.code));

      if (existing) {
        throw new ConflictException('货品编码已存在');
      }

      const currentStock = data.currentStock || 0;

      const config = await this.getThresholdConfig();
      const sellableStatus = this.calculateSellableStatus(currentStock, config);

      const [record] = await this.db
        .insert(product)
        .values({
          name: data.name,
          code: data.code,
          currentStock: currentStock,
          safetyStock: data.safetyStock,
          sellableStatus: sellableStatus,
          imageAttachment: data.imageAttachment || null,
          category: data.category || null,
          assetLedger: data.assetLedger,
          createdBy: userId,
          updatedBy: userId,
        })
        .returning();

      return {
        id: record.id,
        name: record.name,
        code: record.code,
        currentStock: record.currentStock || 0,
        safetyStock: record.safetyStock || 0,
        imageAttachment: record.imageAttachment,
        assetLedger: record.assetLedger,
        category: record.category,
        createdAt: record.createdAt.toISOString(),
        updatedAt: record.updatedAt.toISOString(),
      };
    } catch (error) {
      this.logger.error('创建货品失败', error);
      throw error;
    }
  }

  async findAll(params: ProductListParams): Promise<ProductListResponse> {
    try {
      const { page = 1, pageSize = 20, keyword, status, warehouse, sortField, sortOrder } = params;
      const offset = (page - 1) * pageSize;

      const conditions = [];
      if (keyword) {
        const escaped = escapeLikePattern(keyword);
        const pattern = `%${escaped}%`;
        conditions.push(
          or(
            like(product.name, pattern),
            like(product.code, pattern),
            like(sql`${product.assetLedger}::text`, pattern),
          ),
        );
      }

      // New records carry all lines in items. Legacy single-product records use header columns.
      const movementLines = (table: typeof inboundRecord | typeof outboundRecord) => sql`
        FROM ${table}
        CROSS JOIN LATERAL jsonb_array_elements(
          CASE WHEN jsonb_typeof(${table.items}) = 'array' AND ${table.items} <> '[]'::jsonb
            THEN ${table.items}
            ELSE jsonb_build_array(jsonb_build_object('productId', ${table.productId}, 'quantity', ${table.quantity}))
          END
        ) AS line
        WHERE line->>'productId' = ${product.id}::text
        ${warehouse ? sql`AND trim(${product.assetLedger}->>${'库房区域'}) = ${warehouse}` : sql``}
      `;
      const sumQuantity = (table: typeof inboundRecord | typeof outboundRecord) =>
        sql`(SELECT coalesce(sum((line->>'quantity')::integer), 0) ${movementLines(table)})`;
      const stock = sql<number>`coalesce(${product.currentStock}, 0)`;
      if (status === 'lowStock') conditions.push(sql`(${stock}) < 10`);
      else if (status === 'shipped' || status === 'received') {
        const records = status === 'received' ? inboundRecord : outboundRecord;
        conditions.push(sql`EXISTS (SELECT 1 ${movementLines(records)} AND (line->>'quantity')::integer > 0)`);
      }
      else if (status) conditions.push(eq(product.sellableStatus, status));
      const whereClause = and(...conditions);

      const [countResult] = await this.db
        .select({ count: count() })
        .from(product)
        .where(whereClause || sql`TRUE`);

      let orderByClause;
      if (sortField === 'currentStock') {
        orderByClause = sortOrder === 'asc'
          ? asc(stock)
          : desc(stock);
      } else {
        orderByClause = desc(product.createdAt);
      }

      const records = await this.db
        .select({ record: product, stock })
        .from(product)
        .where(whereClause)
        .orderBy(orderByClause, asc(product.id))
        .limit(pageSize)
        .offset(offset);

      const items: Product[] = records.map(({record, stock: quantity}) => {
        const currentStock = Number(quantity);

        return {
          id: record.id,
          name: record.name,
          code: record.code,
          currentStock: currentStock,
          safetyStock: record.safetyStock || 0,
          imageAttachment: record.imageAttachment,
          assetLedger: record.assetLedger,
          category: record.category,
          createdAt: record.createdAt.toISOString(),
          updatedAt: record.updatedAt.toISOString(),
        };
      });

      return {
        items,
        total: Number(countResult.count),
        page,
        pageSize,
      };
    } catch (error) {
      this.logger.error('获取货品列表失败', error);
      throw error;
    }
  }

  async findAllList(): Promise<Product[]> {
    const records = await this.db.select().from(product).orderBy(desc(product.createdAt));
    
    return records.map(record => ({
      id: record.id,
      name: record.name,
      code: record.code,
      currentStock: record.currentStock || 0,
      safetyStock: record.safetyStock || 0,
      imageAttachment: record.imageAttachment,
      assetLedger: record.assetLedger,
      category: record.category,
      createdAt: record.createdAt.toISOString(),
      updatedAt: record.updatedAt.toISOString(),
    }));
  }

  async findOne(id: string): Promise<Product> {
    try {
      const [record] = await this.db
        .select()
        .from(product)
        .where(eq(product.id, id));

      if (!record) {
        throw new NotFoundException('货品不存在');
      }

      const currentStock = record.currentStock || 0;

      return {
        id: record.id,
        name: record.name,
        code: record.code,
        currentStock: currentStock,
        safetyStock: record.safetyStock || 0,
        imageAttachment: record.imageAttachment,
        assetLedger: record.assetLedger,
        category: record.category,
        createdAt: record.createdAt.toISOString(),
        updatedAt: record.updatedAt.toISOString(),
      };
    } catch (error) {
      this.logger.error('获取货品详情失败', error);
      throw error;
    }
  }

  async findByIds(ids: string[]): Promise<Product[]> {
    if (ids.length === 0) return [];
    
    const records = await this.db
      .select()
      .from(product)
      .where(sql`${product.id} = ANY(${ids})`);
    
    return records.map(record => ({
      id: record.id,
      name: record.name,
      code: record.code,
      currentStock: record.currentStock || 0,
      safetyStock: record.safetyStock || 0,
      imageAttachment: record.imageAttachment,
      assetLedger: record.assetLedger,
      category: record.category,
      createdAt: record.createdAt.toISOString(),
      updatedAt: record.updatedAt.toISOString(),
    }));
  }

  async update(id: string, data: UpdateProductRequest, userId?: string): Promise<Product> {
    try {
      if (data.currentStock !== undefined && (!Number.isSafeInteger(data.currentStock) || data.currentStock < 0)) {
        throw new BadRequestException('当前库存必须是非负整数');
      }

      const [existing] = await this.db
        .select()
        .from(product)
        .where(eq(product.id, id));

      if (!existing) {
        throw new NotFoundException('货品不存在');
      }

      if (data.code && data.code !== existing.code) {
        const [codeExists] = await this.db
          .select()
          .from(product)
          .where(eq(product.code, data.code));
        if (codeExists) {
          throw new ConflictException('货品编码已存在');
        }
      }

      const config = await this.getThresholdConfig();
      const currentStock = data.currentStock ?? existing.currentStock;

      let sellableStatus = existing.sellableStatus;

      if (data.currentStock !== undefined) {
      sellableStatus = this.calculateSellableStatus(currentStock, config);
      }

      const updateData: Partial<typeof product.$inferInsert> = {};
      if (data.name !== undefined) updateData.name = data.name;
      if (data.code !== undefined) updateData.code = data.code;
      if (data.currentStock !== undefined) updateData.currentStock = data.currentStock;
      if (data.safetyStock !== undefined) updateData.safetyStock = data.safetyStock;
      if (data.imageAttachment !== undefined) updateData.imageAttachment = data.imageAttachment;
      if (data.assetLedger !== undefined) updateData.assetLedger = data.assetLedger;
      if (data.category !== undefined) updateData.category = data.category;
      updateData.sellableStatus = sellableStatus;
      if (userId) updateData.updatedBy = userId;

      const [record] = await this.db
        .update(product)
        .set(updateData)
        .where(eq(product.id, id))
        .returning();

      return {
        id: record.id,
        name: record.name,
        code: record.code,
        currentStock: record.currentStock || 0,
        safetyStock: record.safetyStock || 0,
        imageAttachment: record.imageAttachment,
        assetLedger: record.assetLedger,
        category: record.category,
        createdAt: record.createdAt.toISOString(),
        updatedAt: record.updatedAt.toISOString(),
      };
    } catch (error) {
      this.logger.error('更新货品失败', error);
      throw error;
    }
  }

  async remove(id: string): Promise<void> {
    try {
      const [existing] = await this.db
        .select()
        .from(product)
        .where(eq(product.id, id));

      if (!existing) {
        throw new NotFoundException('货品不存在');
      }

      await this.db.transaction(async (tx) => {
        await tx.delete(inboundRecord).where(eq(inboundRecord.productId, id));
        await tx.delete(outboundRecord).where(eq(outboundRecord.productId, id));
        await tx.delete(alertRecord).where(eq(alertRecord.productId, id));
        await tx.delete(product).where(eq(product.id, id));
      });
    } catch (error) {
      this.logger.error('删除货品失败', error);
      throw error;
    }
  }

  async removeBatch(ids: string[]): Promise<{ deleted: string[]; failed: { id: string; reason: string }[] }> {
    const uniqueIds = [...new Set((ids || []).filter(Boolean))];
    // 删除货品时一并清理关联业务记录，历史记录不再阻止货品删除。
    const deleted: string[] = [];
    const failed: { id: string; reason: string }[] = [];
    await this.db.transaction(async (tx) => {
      for (const id of uniqueIds) {
        const [existing] = await tx.select({ id: product.id }).from(product).where(eq(product.id, id));
        if (!existing) { failed.push({ id, reason: '货品不存在' }); continue; }
        await tx.delete(inboundRecord).where(eq(inboundRecord.productId, id));
        await tx.delete(outboundRecord).where(eq(outboundRecord.productId, id));
        await tx.delete(alertRecord).where(eq(alertRecord.productId, id));
        await tx.delete(product).where(eq(product.id, id));
        deleted.push(id);
      }
    });
    return { deleted, failed };
/*
    if (uniqueIds.length === 0) throw new BadRequestException('请选择要删除的货品');
    const failed: { id: string; reason: string }[] = [];
    const deletable: string[] = [];
    for (const id of uniqueIds) {
      const [existing] = await this.db.select().from(product).where(eq(product.id, id));
      if (!existing) { failed.push({ id, reason: '货品不存在' }); continue; }
      if ((existing.currentStock || 0) > 0) { failed.push({ id, reason: '仍有库存，不能删除' }); continue; }
      const [inbound] = await this.db.select({ id: inboundRecord.id }).from(inboundRecord).where(eq(inboundRecord.productId, id)).limit(1);
      const [outbound] = await this.db.select({ id: outboundRecord.id }).from(outboundRecord).where(eq(outboundRecord.productId, id)).limit(1);
      const [alert] = await this.db.select({ id: alertRecord.id }).from(alertRecord).where(eq(alertRecord.productId, id)).limit(1);
      if (inbound || outbound) { failed.push({ id, reason: '存在入库或出库记录，不能删除' }); continue; }
      if (alert) { failed.push({ id, reason: '存在库存预警记录，不能删除' }); continue; }
      deletable.push(id);
    }
    if (failed.length > 0) return { deleted: [], failed };
    await this.db.transaction(async (tx) => {
      for (const id of deletable) await tx.delete(product).where(eq(product.id, id));
    });
    return { deleted: deletable, failed: [] };
  }

*/
  }

  async getWarehouseStock(productId: string): Promise<ProductWarehouseStockResponse> {
    try {
      const [productData] = await this.db
        .select()
        .from(product)
        .where(eq(product.id, productId));

      if (!productData) {
        throw new NotFoundException('货品不存在');
      }

      // 入库统计：单货品记录 + 多货品 items 展开（UNION ALL）
      const inboundRows = await this.db.execute<{ warehouse: string | null; quantity: number }>(sql`
        SELECT
          u.warehouse,
          COALESCE(SUM(u.quantity), 0)::int AS quantity
        FROM (
          SELECT ${inboundRecord.warehouse} AS warehouse, ${inboundRecord.quantity} AS quantity
          FROM ${inboundRecord}
          WHERE ${inboundRecord.productId} = ${productId}::uuid
            AND coalesce(${inboundRecord.items}, '[]'::jsonb) = '[]'::jsonb
          UNION ALL
          SELECT ${inboundRecord.warehouse} AS warehouse, (item->>'quantity')::int AS quantity
          FROM ${inboundRecord}, jsonb_array_elements(${inboundRecord.items}) AS item
          WHERE item->>'productId' = ${productId}
        ) AS u
        GROUP BY u.warehouse
      `);

      // 出库统计：单货品记录 + 多货品 items 展开（UNION ALL）
      const outboundRows = await this.db.execute<{ warehouse: string | null; quantity: number }>(sql`
        SELECT
          u.warehouse,
          COALESCE(SUM(u.quantity), 0)::int AS quantity
        FROM (
          SELECT ${outboundRecord.warehouse} AS warehouse, ${outboundRecord.quantity} AS quantity
          FROM ${outboundRecord}
          WHERE ${outboundRecord.productId} = ${productId}::uuid
            AND coalesce(${outboundRecord.items}, '[]'::jsonb) = '[]'::jsonb
          UNION ALL
          SELECT ${outboundRecord.warehouse} AS warehouse, (item->>'quantity')::int AS quantity
          FROM ${outboundRecord}, jsonb_array_elements(${outboundRecord.items}) AS item
          WHERE item->>'productId' = ${productId}
        ) AS u
        GROUP BY u.warehouse
      `);

      const warehouseMap = new Map<string, ProductWarehouseStock>();

      const ledgerWarehouse = (productData.assetLedger as Record<string, string> | null)?.['库房区域']?.trim();
      if (ledgerWarehouse && inboundRows.length === 0 && outboundRows.length === 0) {
        const initialStock = Number(productData.currentStock) || 0;
        warehouseMap.set(ledgerWarehouse, {
          warehouseId: ledgerWarehouse,
          warehouseName: ledgerWarehouse,
          inboundQuantity: initialStock,
          outboundQuantity: 0,
          currentStock: initialStock,
        });
      }

      for (const item of inboundRows) {
        const warehouse = item.warehouse || '默认仓库';
        warehouseMap.set(warehouse, {
          warehouseId: warehouse,
          warehouseName: warehouse,
          inboundQuantity: Number(item.quantity) || 0,
          outboundQuantity: 0,
          currentStock: Number(item.quantity) || 0,
        });
      }

      for (const item of outboundRows) {
        const warehouse = item.warehouse || '默认仓库';
        if (warehouseMap.has(warehouse)) {
          const ws = warehouseMap.get(warehouse)!;
          ws.outboundQuantity = Number(item.quantity) || 0;
          ws.currentStock = Math.max(0, ws.inboundQuantity - ws.outboundQuantity);
        } else {
          const outQty = Number(item.quantity) || 0;
          warehouseMap.set(warehouse, {
            warehouseId: warehouse,
            warehouseName: warehouse,
            inboundQuantity: 0,
            outboundQuantity: outQty,
            currentStock: 0,
          });
        }
      }

      const warehouses = Array.from(warehouseMap.values());

      return {
        productId,
        productName: productData.name,
        totalStock: productData.currentStock || 0,
        warehouses,
      };
    } catch (error) {
      this.logger.error('获取货品仓库库存失败', error);
      throw error;
    }
  }

  async updateThresholdConfig(data: { emergencyDays?: number; safeDays?: number; overstockDays?: number }): Promise<SellableDaysThresholdConfig> {
    const configs = [
      { key: 'emergency_days', value: String(data.emergencyDays ?? 50) },
      { key: 'safe_days', value: String(data.safeDays ?? 55) },
      { key: 'overstock_days', value: String(data.overstockDays ?? 90) },
    ];

    for (const { key, value } of configs) {
      await this.db
        .insert(systemConfig)
        .values({
          configKey: key,
          configValue: value,
          description: `${key} threshold`,
        })
        .onConflictDoUpdate({
          target: systemConfig.configKey,
          set: { configValue: value },
        });
    }

    return {
      emergencyDays: data.emergencyDays ?? 50,
      safeDays: data.safeDays ?? 55,
      overstockDays: data.overstockDays ?? 90,
    };
  }
}
