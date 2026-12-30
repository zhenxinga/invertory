import { Injectable, Inject, Logger } from '@nestjs/common';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import * as sqliteSchema from '@server/database/sqlite/business.schema';
import { product, inboundRecord, outboundRecord, alertRecord } from '@server/database/sqlite/business.schema';
import { LOCAL_DRIZZLE_DATABASE } from '@server/database/sqlite/tokens';
import { eq, and, gte, lte, sql, count, sum, desc } from 'drizzle-orm';

@Injectable()
export class DashboardService {
  private readonly logger = new Logger(DashboardService.name);

  constructor(
    @Inject(LOCAL_DRIZZLE_DATABASE) private readonly db: BetterSQLite3Database<typeof sqliteSchema>,
  ) {}

  async getRecentAlerts(limit: number = 5): Promise<{
    id: string;
    productId: string;
    productName: string;
    alertType: string;
    currentStock: number;
    safetyStock: number;
    createdAt: string;
  }[]> {
    const alerts = await this.db
      .select()
      .from(alertRecord)
      .orderBy(desc(alertRecord.createdAt))
      .limit(limit);

    return alerts.map(alert => ({
      id: alert.id,
      productId: alert.productId,
      productName: alert.productName,
      alertType: alert.alertType,
      currentStock: alert.currentStock,
      safetyStock: alert.safetyStock,
      createdAt: alert.createdAt,
    }));
  }

  async getRecentTransactions(limit: number = 10): Promise<{
    id: string;
    type: 'inbound' | 'outbound';
    productName: string;
    quantity: number;
    operator: string;
    createdAt: string;
  }[]> {
    const inboundItems = await this.db
      .select({
        id: inboundRecord.id,
        productName: inboundRecord.items,
        quantity: inboundRecord.quantity,
        operator: inboundRecord.operator,
        createdAt: inboundRecord.createdAt,
      })
      .from(inboundRecord)
      .orderBy(desc(inboundRecord.createdAt))
      .limit(limit);

    const outboundItems = await this.db
      .select({
        id: outboundRecord.id,
        productName: outboundRecord.items,
        quantity: outboundRecord.quantity,
        operator: outboundRecord.operator,
        createdAt: outboundRecord.createdAt,
      })
      .from(outboundRecord)
      .orderBy(desc(outboundRecord.createdAt))
      .limit(limit);

    const inboundTrans = inboundItems.map(item => {
      const items = item.productName as any[] || [];
      return {
        id: item.id,
        type: 'inbound' as const,
        productName: items[0]?.productName || '未知货品',
        quantity: item.quantity,
        operator: item.operator,
        createdAt: item.createdAt,
      };
    });

    const outboundTrans = outboundItems.map(item => {
      const items = item.productName as any[] || [];
      return {
        id: item.id,
        type: 'outbound' as const,
        productName: items[0]?.productName || '未知货品',
        quantity: item.quantity,
        operator: item.operator,
        createdAt: item.createdAt,
      };
    });

    return [...inboundTrans, ...outboundTrans]
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, limit);
  }

  async getStatistics() {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const todayEnd = new Date(today);
    todayEnd.setHours(23, 59, 59, 999);
    const todayStartIso = today.toISOString();
    const todayEndIso = todayEnd.toISOString();

    // 基础库存统计
    const [totalStats] = await this.db
      .select({
        stockQuantity: sql<number>`COALESCE(SUM(${product.currentStock}), 0)`,
        productCount: count(product.id),
      })
      .from(product);

    // 今日出入库（包含单货品 + 多货品 items 展开）
    const [inboundStats] = await this.db
      .select({
        total: sql<number>`COALESCE(SUM(${inboundRecord.quantity} + COALESCE((SELECT SUM(CAST(json_extract(item.value, '$.quantity') AS INTEGER)) FROM json_each(${inboundRecord.items}) AS item), 0)), 0)`,
      })
      .from(inboundRecord)
      .where(and(gte(inboundRecord.createdAt, todayStartIso), lte(inboundRecord.createdAt, todayEndIso)));

    const [outboundStats] = await this.db
      .select({
        total: sql<number>`COALESCE(SUM(${outboundRecord.quantity} + COALESCE((SELECT SUM(CAST(json_extract(item.value, '$.quantity') AS INTEGER)) FROM json_each(${outboundRecord.items}) AS item), 0)), 0)`,
      })
      .from(outboundRecord)
      .where(and(gte(outboundRecord.createdAt, todayStartIso), lte(outboundRecord.createdAt, todayEndIso)));

    // 分类分布
    const categoryStats = await this.db
      .select({
        category: product.category,
        count: count(product.id),
      })
      .from(product)
      .where(sql`${product.category} IS NOT NULL`)
      .groupBy(product.category);

    // 按库存数量阈值统计紧急和充足状态
    const [warningResult] = await this.db
      .select({ count: count() })
      .from(product)
      .where(sql`${product.currentStock} <= 50`);

    const [overstockResult] = await this.db
      .select({ count: count() })
      .from(product)
      .where(sql`${product.currentStock} > 90`);

    // 以分仓管理配置为准，统计已配置仓库的净库存
    const jsonPath = '$."' + '库房区域' + '"';
    const warehouseStats = this.db.all(sql`
      WITH warehouse_list AS (
        SELECT DISTINCT trim(json_extract(${product.assetLedger}, ${jsonPath})) AS warehouse_name
        FROM ${product}
        WHERE json_extract(${product.assetLedger}, ${jsonPath}) IS NOT NULL
          AND trim(json_extract(${product.assetLedger}, ${jsonPath})) <> ''
      )
      SELECT warehouse_list.warehouse_name AS warehouse,
        COUNT(${product.id}) AS count,
        COALESCE(SUM(${product.currentStock}), 0) AS quantity
      FROM warehouse_list
      LEFT JOIN ${product} ON trim(json_extract(${product.assetLedger}, ${jsonPath})) = warehouse_list.warehouse_name
      GROUP BY warehouse_list.warehouse_name
      ORDER BY warehouse_list.warehouse_name
    `) as Array<{ warehouse: string; count: number; quantity: number }>;

    const warehouseInboundStats = warehouseStats.map(item => ({
      warehouse: item.warehouse,
      count: Number(item.count),
      quantity: Number(item.quantity),
    }));

    return {
      totalStockQuantity: Number(totalStats.stockQuantity),
      totalProductCount: Number(totalStats.productCount),
      todayInbound: Number(inboundStats.total),
      todayOutbound: Number(outboundStats.total),
      warningProductCount: Number(warningResult.count),
      overstockProductCount: Number(overstockResult.count),
      categoryDistribution: categoryStats.map(item => ({
        category: item.category || '未分类',
        value: Number(item.count),
        count: Number(item.count),
      })),
      warehouseDistribution: warehouseInboundStats.map(item => ({
        category: item.warehouse || '默认仓库',
        count: Number(item.count),
        value: Number(item.quantity),
      })),
      warehouseValues: warehouseStats.map(item => ({
        warehouse: item.warehouse || '默认仓库',
        count: Number(item.count),
        quantity: Number(item.quantity),
      })),
    };
  }

  async getAlerts() {
    return this.getRecentAlerts(5);
  }
}
