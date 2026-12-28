import { Injectable, Inject, Logger, NotFoundException } from '@nestjs/common';
import { DRIZZLE_DATABASE, type PostgresJsDatabase } from '@lark-apaas/fullstack-nestjs-core';
import { alertRecord, product } from '@server/database/schema';
import { eq, desc, asc, and, sql, count, gte, inArray } from 'drizzle-orm';
import type {
  AlertRecord,
  AlertListParams,
  AlertListResponse,
  AlertStatistics,
  HighFrequencyAlertProduct,
  HandleAlertRequest,
  AlertType,
  UpdateAlertStatusRequest,
} from '@shared/api.interface';

@Injectable()
export class AlertService {
  private readonly logger = new Logger(AlertService.name);

  constructor(
    @Inject(DRIZZLE_DATABASE) private readonly db: PostgresJsDatabase,
  ) {}

  async createFromProductStock(productId: string): Promise<AlertRecord | null> {
    const [productData] = await this.db
      .select()
      .from(product)
      .where(eq(product.id, productId));

    if (!productData) {
      return null;
    }

    const currentStock = productData.currentStock || 0;
    const safetyStock = productData.safetyStock || 0;
    
    if (currentStock > safetyStock) {
      return null;
    }

    const existingAlerts = await this.db
      .select()
      .from(alertRecord)
      .where(
        and(
          eq(alertRecord.productId, productId),
          inArray(alertRecord.alertType, ['out_of_stock', 'low_stock']),
          eq(alertRecord.isHandled, false),
        ),
      );

    if (existingAlerts.length > 0) {
      return this.mapToAlertRecord(existingAlerts[0]);
    }

    const [record] = await this.db
      .insert(alertRecord)
      .values({
        productId: productData.id,
        productName: productData.name,
        alertType: currentStock === 0 ? 'out_of_stock' : 'low_stock',
        currentStock: currentStock,
        safetyStock: safetyStock,
        shortAmount: safetyStock - currentStock,
      })
      .returning();

    return this.mapToAlertRecord(record);
  }

  // 查询预警列表
  async findAll(params: AlertListParams): Promise<AlertListResponse> {
    try {
      const { page = 1, pageSize = 20, alertType, isHandled } = params;
      const offset = (page - 1) * pageSize;

      const conditions = [];
      if (alertType) {
        conditions.push(eq(alertRecord.alertType, alertType));
      }
      if (params.unreadOnly) {
        conditions.push(eq(alertRecord.isRead, false));
      }
      if (isHandled !== undefined) {
        conditions.push(eq(alertRecord.isHandled, isHandled));
      }

      const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

      const [countResult] = await this.db
        .select({ count: count() })
        .from(alertRecord)
        .where(whereClause || sql`TRUE`);

      const query = whereClause
        ? this.db.select().from(alertRecord).where(whereClause)
        : this.db.select().from(alertRecord);

      // 预警优先级以实时库存为准：库存越少，排名越靠前。
      const records = await query
        .orderBy(asc(alertRecord.currentStock), asc(alertRecord.createdAt))
        .limit(pageSize)
        .offset(offset);

      const items = records.map(record => this.mapToAlertRecord(record));

      return {
        items,
        total: Number(countResult.count),
        page,
        pageSize,
      };
    } catch (error) {
      this.logger.error('获取预警列表失败', error);
      throw error;
    }
  }

  async findOne(id: string): Promise<AlertRecord> {
    try {
      const [record] = await this.db
        .select()
        .from(alertRecord)
        .where(eq(alertRecord.id, id));

      if (!record) {
        throw new NotFoundException('预警记录不存在');
      }

      return this.mapToAlertRecord(record);
    } catch (error) {
      this.logger.error('获取预警详情失败', error);
      throw error;
    }
  }

  async updateStatus(id: string, data: UpdateAlertStatusRequest): Promise<AlertRecord> {
    try {
      const [existing] = await this.db
        .select()
        .from(alertRecord)
        .where(eq(alertRecord.id, id));

      if (!existing) {
        throw new NotFoundException('预警记录不存在');
      }

      const updateData: Partial<typeof alertRecord.$inferInsert> = {};
      if (data.isRead !== undefined) updateData.isRead = data.isRead;
      if (data.isHandled !== undefined) {
        updateData.isHandled = data.isHandled;
        if (data.isHandled) {
          updateData.handledAt = new Date();
        }
      }

      const [record] = await this.db
        .update(alertRecord)
        .set(updateData)
        .where(eq(alertRecord.id, id))
        .returning();

      return this.mapToAlertRecord(record);
    } catch (error) {
      this.logger.error('更新预警状态失败', error);
      throw error;
    }
  }

  async markAsRead(id: string): Promise<AlertRecord> {
    return this.updateStatus(id, { isRead: true });
  }

  async markAsHandled(id: string): Promise<AlertRecord> {
    return this.updateStatus(id, { isHandled: true });
  }

  async getStatistics(): Promise<AlertStatistics> {
    const now = new Date();
    const firstDayOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const firstDayOfMonthIso = firstDayOfMonth.toISOString();

    const [stats] = await this.db
      .select({
        total: count(),
        pending: sql<number>`count(*) filter (where ${alertRecord.isHandled} = false)`,
        emergency: sql<number>`count(*) filter (where ${alertRecord.alertType} = 'emergency')`,
        overstock: sql<number>`count(*) filter (where ${alertRecord.alertType} = 'overstock')`,
        thisMonth: sql<number>`count(*) filter (where ${alertRecord.createdAt} >= ${firstDayOfMonthIso}::timestamptz)`,
        handled: sql<number>`count(*) filter (where ${alertRecord.isHandled} = true)`,
      })
      .from(alertRecord);

    const total = Number(stats.total) || 1;
    const handled = Number(stats.handled);

    return {
      totalCount: Number(stats.total),
      pendingCount: Number(stats.pending),
      emergencyCount: Number(stats.emergency),
      overstockCount: Number(stats.overstock),
      thisMonthCount: Number(stats.thisMonth),
      handledCount: handled,
      handleRate: Math.round((handled / total) * 100),
    };
  }

  async getHighFrequencyAlerts(limit: number): Promise<HighFrequencyAlertProduct[]> {
    // 这里展示的是库存预警排名，而不是历史预警次数排名。
    const result = await this.db
      .select({
        productId: product.id,
        productName: product.name,
        currentStock: product.currentStock,
      })
      .from(product)
      .orderBy(asc(product.currentStock), asc(product.name))
      .limit(limit);

    return result.map(item => ({
      productId: item.productId,
      productName: item.productName,
      // 保留接口字段，前端将其作为“库存数量”显示。
      alertCount: Number(item.currentStock || 0),
      lastAlertAt: new Date().toISOString(),
    }));
  }

  async handleAlert(id: string, data: HandleAlertRequest): Promise<AlertRecord> {
    return this.updateStatus(id, { isHandled: data.isHandled });
  }

  async getNotificationSettings(userId: string): Promise<any> {
    return {
      email: true,
      inApp: true,
      emergencyOnly: false,
    };
  }

  async saveNotificationSettings(userId: string, data: any): Promise<any> {
    return data;
  }

  async migrateLocalStorage(userId: string, data: any): Promise<any> {
    return { success: true, migrated: 0 };
  }

  async syncAlertsFromProducts(): Promise<void> {
    const products = await this.db.select().from(product);
    const productIds: string[] = products.map((prod: typeof product.$inferSelect) => prod.id);

    // 批量查询所有已有未处理紧急预警的 productId
    let existingProductIds: string[] = [];
    if (productIds.length > 0) {
      const existingAlerts = await this.db
        .select({ productId: alertRecord.productId })
        .from(alertRecord)
        .where(
          and(
            inArray(alertRecord.productId, productIds),
            eq(alertRecord.isHandled, false),
          ),
        );
      existingProductIds = existingAlerts.map(
        (item: { productId: string }) => item.productId,
      );
    }

    const existingSet = new Set(existingProductIds);
    await Promise.all(
      products.map(async (prod: typeof product.$inferSelect) => {
        if (!existingSet.has(prod.id)) return;
        const currentStock = prod.currentStock || 0;
        const safetyStock = prod.safetyStock || 0;
        await this.db
          .update(alertRecord)
          .set({
            productName: prod.name,
            currentStock,
            safetyStock,
            shortAmount: Math.max(safetyStock - currentStock, 0),
            updatedAt: new Date(),
          })
          .where(and(eq(alertRecord.productId, prod.id), eq(alertRecord.isHandled, false)));
      }),
    );
    const productsNeedingAlerts = products.filter(
      (prod: typeof product.$inferSelect) => {
        const currentStock = prod.currentStock || 0;
        const safetyStock = prod.safetyStock || 0;
        return !existingSet.has(prod.id);
      },
    );

    if (productsNeedingAlerts.length === 0) return;

    await this.db.insert(alertRecord).values(
      productsNeedingAlerts.map(
        (prod: typeof product.$inferSelect) => {
          const currentStock = prod.currentStock || 0;
          const safetyStock = prod.safetyStock || 0;
          return {
            productId: prod.id,
            productName: prod.name,
            alertType: 'emergency' as const,
            currentStock,
            safetyStock,
            shortAmount: safetyStock - currentStock,
          };
        },
      ),
    );
  }

  /** Aggregate serialized assets into SKU/model inventory before deciding whether to alert. */
  async getInventorySummary() {
    const products = await this.db.select().from(product);
    const groups = new Map<string, any>();
    for (const item of products) {
      const key = item.code || item.name;
      const current = Number(item.currentStock || 0);
      const safety = Number(item.safetyStock || 0);
      const group = groups.get(key) || {
        skuCode: item.code, productName: item.name, totalCount: 0, availableCount: 0,
        safetyStock: 0, productIds: [], alertStatus: 'normal', shortage: 0,
      };
      group.totalCount += 1;
      group.availableCount += Math.max(0, current);
      group.safetyStock = Math.max(group.safetyStock, safety);
      group.productIds.push(item.id);
      groups.set(key, group);
    }
    return Array.from(groups.values()).map(group => ({
      ...group,
      shortage: Math.max(0, group.safetyStock - group.availableCount),
      alertStatus: group.availableCount === 0 ? 'out_of_stock' : group.availableCount < group.safetyStock ? 'low_stock' : 'normal',
    })).sort((a, b) => a.availableCount - b.availableCount);
  }

  async remove(id: string): Promise<void> {
    try {
      const [existing] = await this.db
        .select()
        .from(alertRecord)
        .where(eq(alertRecord.id, id));

      if (!existing) {
        throw new NotFoundException('预警记录不存在');
      }

      await this.db.delete(alertRecord).where(eq(alertRecord.id, id));
    } catch (error) {
      this.logger.error('删除预警记录失败', error);
      throw error;
    }
  }

  async getAlertStats(): Promise<{
    total: number;
    unread: number;
    unhandled: number;
    emergency: number;
    overstock: number;
  }> {
    const [stats] = await this.db
      .select({
        total: count(),
        unread: sql<number>`count(*) filter (where ${alertRecord.isRead} = false)`,
        unhandled: sql<number>`count(*) filter (where ${alertRecord.isHandled} = false)`,
        emergency: sql<number>`count(*) filter (where ${alertRecord.alertType} = 'emergency')`,
        overstock: sql<number>`count(*) filter (where ${alertRecord.alertType} = 'overstock')`,
      })
      .from(alertRecord);

    return {
      total: Number(stats.total),
      unread: Number(stats.unread),
      unhandled: Number(stats.unhandled),
      emergency: Number(stats.emergency),
      overstock: Number(stats.overstock),
    };
  }

  async checkAllProductsAndCreateAlerts(): Promise<number> {
    const products = await this.db.select().from(product);
    const groups = new Map<string, { representative: typeof product.$inferSelect; current: number; safety: number }>();
    for (const p of products) {
      const key = p.code || p.name;
      const group = groups.get(key) || { representative: p, current: 0, safety: 0 };
      group.current += Math.max(0, Number(p.currentStock || 0));
      group.safety = Math.max(group.safety, Number(p.safetyStock || 0));
      groups.set(key, group);
    }
    const aggregated = Array.from(groups.values()).filter(g => g.current < g.safety);
    const lowStockProductIds = aggregated.map(g => g.representative.id);

    // 批量查询所有已有未处理紧急预警的 productId
    let existingProductIds: string[] = [];
    if (lowStockProductIds.length > 0) {
      const existingAlerts = await this.db
        .select({ productId: alertRecord.productId })
        .from(alertRecord)
        .where(
          and(
            inArray(alertRecord.productId, lowStockProductIds),
            eq(alertRecord.alertType, 'emergency'),
            eq(alertRecord.isHandled, false),
          ),
        );
      existingProductIds = existingAlerts.map(
        (item: { productId: string }) => item.productId,
      );
    }

    const existingSet = new Set(existingProductIds);
    const productsToAlert = aggregated.filter(g => !existingSet.has(g.representative.id));

    if (productsToAlert.length > 0) {
      await this.db.insert(alertRecord).values(
        productsToAlert.map((g) => {
          const p = g.representative;
          const currentStock = g.current;
          const safetyStock = g.safety;
          return {
            productId: p.id,
            productName: p.name,
            alertType: 'emergency' as const,
            currentStock,
            safetyStock,
            shortAmount: safetyStock - currentStock,
          };
        }),
      );
    }

    return productsToAlert.length;
  }

  private mapToAlertRecord(record: typeof alertRecord.$inferSelect): AlertRecord {
    return {
      id: record.id,
      productId: record.productId,
      productName: record.productName,
      alertType: record.alertType as AlertType,
      currentStock: record.currentStock,
      safetyStock: record.safetyStock,
      shortAmount: record.shortAmount,
      isRead: record.isRead,
      isHandled: record.isHandled,
      handledAt: record.handledAt?.toISOString(),
      createdAt: record.createdAt.toISOString(),
      updatedAt: record.updatedAt.toISOString(),
    };
  }
}
