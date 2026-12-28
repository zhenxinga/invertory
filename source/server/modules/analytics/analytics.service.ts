import { Injectable, Inject, Logger } from '@nestjs/common';
import { DRIZZLE_DATABASE, type PostgresJsDatabase } from '@lark-apaas/fullstack-nestjs-core';
import { product, inboundRecord, outboundRecord, alertRecord, warehouse } from '@server/database/schema';
import { eq, and, gte, lte, sql, count, sum, desc } from 'drizzle-orm';
import type { AnalyticsData, AnalyticsParams } from '@shared/api.interface';

@Injectable()
export class AnalyticsService {
  private readonly logger = new Logger(AnalyticsService.name);

  constructor(
    @Inject(DRIZZLE_DATABASE) private readonly db: PostgresJsDatabase,
  ) {}

  // 数据统计主入口
  async getAnalyticsData(params?: AnalyticsParams): Promise<AnalyticsData> {
    const { startDate, endDate } = params || {};
    // 包含起止日期，避免同一天查询得到 0 天，后续 dates[0] 为空导致 SQL 使用 undefined。
    const days = startDate && endDate
      ? Math.max(1, Math.floor((new Date(endDate).getTime() - new Date(startDate).getTime()) / (1000 * 60 * 60 * 24)) + 1)
      : 30;

    const [
      stockQuantityTrend,
      inOutboundTrend,
      warehouseStockTrend,
    ] = await Promise.all([
      this.getStockQuantityTrendData(days),
      this.getInOutboundTrendData(days),
      this.getWarehouseStockTrendData(days),
    ]);

    // 计算月度统计数据
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59);

    const [monthlyInboundResult] = await this.db
      .select({
        total: sql<number>`COALESCE(SUM(CASE WHEN jsonb_array_length(COALESCE(${inboundRecord.items}, '[]'::jsonb)) > 0 THEN (SELECT COALESCE(SUM((item->>'quantity')::int), 0) FROM jsonb_array_elements(${inboundRecord.items}) item) ELSE ${inboundRecord.quantity} END), 0)`,
      })
      .from(inboundRecord)
      .where(
        and(
          gte(inboundRecord.createdAt, monthStart),
          lte(inboundRecord.createdAt, monthEnd),
        ),
      );

    const [monthlyOutboundResult] = await this.db
      .select({
        total: sql<number>`COALESCE(SUM(CASE WHEN jsonb_array_length(COALESCE(${outboundRecord.items}, '[]'::jsonb)) > 0 THEN (SELECT COALESCE(SUM((item->>'quantity')::int), 0) FROM jsonb_array_elements(${outboundRecord.items}) item) ELSE ${outboundRecord.quantity} END), 0)`,
      })
      .from(outboundRecord)
      .where(
        and(
          gte(outboundRecord.createdAt, monthStart),
          lte(outboundRecord.createdAt, monthEnd),
        ),
      );

    const monthlyInbound = Number(monthlyInboundResult.total) || 0;
    const monthlyOutbound = Number(monthlyOutboundResult.total) || 0;

    // 计算预警处理率
    const [totalAlertsResult] = await this.db
      .select({ count: count() })
      .from(alertRecord);

    const [handledAlertsResult] = await this.db
      .select({ count: count() })
      .from(alertRecord)
      .where(eq(alertRecord.isHandled, true));

    const totalAlerts = Number(totalAlertsResult.count) || 0;
    const handledAlerts = Number(handledAlertsResult.count) || 0;
    const alertHandleRate = totalAlerts > 0 ? Math.round((handledAlerts / totalAlerts) * 100) : 100;

    return {
      stockQuantityTrend,
      inOutboundTrend,
      monthlyInbound,
      monthlyOutbound,
      alertHandleRate,
      warehouseStockTrend,
    };
  }

  private async getStockQuantityTrendData(days: number): Promise<{ date: string; quantity: number }[]> {
    // 以当前库存数量为基准
    // 根据每日出入库数量倒推历史库存（近似估算）
    const [currentValueResult] = await this.db
      .select({
        stockQuantity: sql<number>`COALESCE(SUM(${product.currentStock}), 0)`,
      })
      .from(product);
    const currentValue = Number(currentValueResult.stockQuantity) || 0;

    const dates: string[] = [];
    const now = new Date();
    for (let i = days - 1; i >= 0; i--) {
      const date = new Date(now);
      date.setDate(date.getDate() - i);
      dates.push(date.toISOString().split('T')[0]);
    }

    const startDateIso = `${dates[0]}T00:00:00Z`;
    const endDateIso = `${dates[dates.length - 1]}T23:59:59Z`;

    // 按日期汇总入库数量（单货品 + 多货品 items 展开 UNION ALL）
    const inboundValueRows = await this.db.execute<{ dateStr: string; value: number }>(sql`
      SELECT
        DATE_TRUNC('day', u.created_at)::date::text AS "dateStr",
        COALESCE(SUM(u.quantity), 0)::int AS value
      FROM (
        SELECT ${inboundRecord.productId} AS product_id, ${inboundRecord.quantity} AS quantity, ${inboundRecord.createdAt} AS created_at
        FROM ${inboundRecord}
        WHERE ${inboundRecord.createdAt} >= ${startDateIso}::timestamptz
          AND ${inboundRecord.createdAt} <= ${endDateIso}::timestamptz
        UNION ALL
        SELECT (item->>'productId')::uuid AS product_id, (item->>'quantity')::int AS quantity, ${inboundRecord.createdAt} AS created_at
        FROM ${inboundRecord}, jsonb_array_elements(${inboundRecord.items}) AS item
        WHERE ${inboundRecord.createdAt} >= ${startDateIso}::timestamptz
          AND ${inboundRecord.createdAt} <= ${endDateIso}::timestamptz
          AND item->>'productId' ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      ) AS u
      INNER JOIN ${product} ON u.product_id = ${product}.id
      GROUP BY DATE_TRUNC('day', u.created_at)::date
      ORDER BY "dateStr"
    `);

    // 按日期汇总出库数量（单货品 + 多货品 items 展开 UNION ALL）
    const outboundValueRows = await this.db.execute<{ dateStr: string; value: number }>(sql`
      SELECT
        DATE_TRUNC('day', u.created_at)::date::text AS "dateStr",
        COALESCE(SUM(u.quantity), 0)::int AS value
      FROM (
        SELECT ${outboundRecord.productId} AS product_id, ${outboundRecord.quantity} AS quantity, ${outboundRecord.createdAt} AS created_at
        FROM ${outboundRecord}
        WHERE ${outboundRecord.createdAt} >= ${startDateIso}::timestamptz
          AND ${outboundRecord.createdAt} <= ${endDateIso}::timestamptz
        UNION ALL
        SELECT (item->>'productId')::uuid AS product_id, (item->>'quantity')::int AS quantity, ${outboundRecord.createdAt} AS created_at
        FROM ${outboundRecord}, jsonb_array_elements(${outboundRecord.items}) AS item
        WHERE ${outboundRecord.createdAt} >= ${startDateIso}::timestamptz
          AND ${outboundRecord.createdAt} <= ${endDateIso}::timestamptz
          AND item->>'productId' ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      ) AS u
      INNER JOIN ${product} ON u.product_id = ${product}.id
      GROUP BY DATE_TRUNC('day', u.created_at)::date
      ORDER BY "dateStr"
    `);

    const inboundValueMap = new Map<string, number>();
    for (const row of inboundValueRows) {
      inboundValueMap.set(row.dateStr, Number(row.value) || 0);
    }
    const outboundValueMap = new Map<string, number>();
    for (const row of outboundValueRows) {
      outboundValueMap.set(row.dateStr, Number(row.value) || 0);
    }

    // 从当前值倒推：历史值 = 当前值 - 之后所有天的净入库量
    // 即：day[i] = currentValue - sum(net[j] for j > i)
    // 先从右往左计算累计净入库
    const result: { date: string; quantity: number }[] = [];
    let cumulativeNetFromToday = 0;

    for (let i = dates.length - 1; i >= 0; i--) {
      const dateStr = dates[i];
      const inVal = inboundValueMap.get(dateStr) || 0;
      const outVal = outboundValueMap.get(dateStr) || 0;
      const net = inVal - outVal;

      // currentValue 是今天结束时的值
      // 第 i 天结束时的值 = currentValue - 从第 i+1 天到今天的累计净入库
      const dayValue = currentValue - cumulativeNetFromToday;
      result.push({ date: dateStr, quantity: Math.round(Math.max(0, dayValue)) });

      cumulativeNetFromToday += net;
    }

    // 反转回日期升序
    return result.reverse();
  }

  private async getInOutboundTrendData(days: number): Promise<{ date: string; inbound: number; outbound: number }[]> {
    const dates: string[] = [];
    const now = new Date();

    for (let i = days - 1; i >= 0; i--) {
      const date = new Date(now);
      date.setDate(date.getDate() - i);
      dates.push(date.toISOString().split('T')[0]);
    }

    const startDateIso = `${dates[0]}T00:00:00Z`;
    const endDateIso = `${dates[dates.length - 1]}T23:59:59Z`;

    const inboundRows = await this.db.execute<{ dateStr: string; total: number }>(sql`
      SELECT
        DATE_TRUNC('day', ${inboundRecord.createdAt})::date::text AS "dateStr",
        COALESCE(SUM(${inboundRecord.quantity} + COALESCE((SELECT SUM((item->>'quantity')::int) FROM jsonb_array_elements(${inboundRecord.items}) item), 0)), 0)::int AS total
      FROM ${inboundRecord}
      WHERE ${inboundRecord.createdAt} >= ${startDateIso}::timestamptz
        AND ${inboundRecord.createdAt} <= ${endDateIso}::timestamptz
      GROUP BY DATE_TRUNC('day', ${inboundRecord.createdAt})::date
      ORDER BY "dateStr"
    `);

    const outboundRows = await this.db.execute<{ dateStr: string; total: number }>(sql`
      SELECT
        DATE_TRUNC('day', ${outboundRecord.createdAt})::date::text AS "dateStr",
        COALESCE(SUM(${outboundRecord.quantity} + COALESCE((SELECT SUM((item->>'quantity')::int) FROM jsonb_array_elements(${outboundRecord.items}) item), 0)), 0)::int AS total
      FROM ${outboundRecord}
      WHERE ${outboundRecord.createdAt} >= ${startDateIso}::timestamptz
        AND ${outboundRecord.createdAt} <= ${endDateIso}::timestamptz
      GROUP BY DATE_TRUNC('day', ${outboundRecord.createdAt})::date
      ORDER BY "dateStr"
    `);

    const inboundMap = new Map<string, number>();
    for (const row of inboundRows) {
      inboundMap.set(row.dateStr, Number(row.total) || 0);
    }
    const outboundMap = new Map<string, number>();
    for (const row of outboundRows) {
      outboundMap.set(row.dateStr, Number(row.total) || 0);
    }

    const result: { date: string; inbound: number; outbound: number }[] = [];
    for (const date of dates) {
      result.push({
        date,
        inbound: inboundMap.get(date) || 0,
        outbound: outboundMap.get(date) || 0,
      });
    }

    return result;
  }

  private async getWarehouseStockTrendData(days: number): Promise<{ date: string; warehouse: string; quantity: number }[]> {
    const now = new Date();
    const endDate = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const startDate = new Date(endDate);
    startDate.setDate(startDate.getDate() - days + 1);
    const startDateIso = startDate.toISOString();
    const endDateIso = new Date(endDate.getTime() + 24 * 60 * 60 * 1000 - 1).toISOString();

    // 用单条 SQL 计算各仓库每天的历史库存累计
    // 1. generate_series 生成日期序列 × 仓库的笛卡尔积
    // 2. 出入库流水按天汇总（单货品 + 多货品 items 展开 UNION ALL）
    // 3. 用窗口函数按仓库维度做累计
    const rows = await this.db.execute<{ date: string; warehouse: string; quantity: number }>(sql`
      WITH date_series AS (
        SELECT generate_series(
          ${startDateIso}::date,
          ${endDateIso}::date,
          '1 day'::interval
        )::date AS day
      ),
      warehouse_list AS (
        SELECT DISTINCT trim(${product.assetLedger}->>${'库房区域'}) AS warehouse_name
        FROM ${product}
        WHERE ${product.assetLedger}->>${'库房区域'} IS NOT NULL
          AND trim(${product.assetLedger}->>${'库房区域'}) <> ''
        UNION
        SELECT DISTINCT trim(warehouse) AS warehouse_name
        FROM (
          SELECT ${inboundRecord.warehouse} AS warehouse FROM ${inboundRecord}
          UNION ALL
          SELECT ${outboundRecord.warehouse} AS warehouse FROM ${outboundRecord}
        ) movement_warehouses
        WHERE warehouse IS NOT NULL AND trim(warehouse) <> ''
      ),
      -- 期初库存（日期范围开始前的累计出入库差）
      opening_stock AS (
        SELECT
          u.warehouse,
          COALESCE(SUM(u.in_qty - u.out_qty), 0)::int AS opening_qty
        FROM (
          SELECT trim(${product.assetLedger}->>${'库房区域'}) AS warehouse,
            ${product.currentStock} AS in_qty, 0 AS out_qty
          FROM ${product}
          WHERE ${product.assetLedger}->>${'库房区域'} IS NOT NULL
            AND trim(${product.assetLedger}->>${'库房区域'}) <> ''
          UNION ALL
          -- 单货品入库
          SELECT ${inboundRecord.warehouse} AS warehouse, ${inboundRecord.quantity} AS in_qty, 0 AS out_qty
          FROM ${inboundRecord}
          WHERE ${inboundRecord.warehouse} IS NOT NULL
            AND ${inboundRecord.createdAt} < ${startDateIso}::timestamptz
          UNION ALL
          -- 多货品入库（items 展开）
          SELECT ${inboundRecord.warehouse} AS warehouse, (item->>'quantity')::int AS in_qty, 0 AS out_qty
          FROM ${inboundRecord}, jsonb_array_elements(${inboundRecord.items}) AS item
          WHERE ${inboundRecord.warehouse} IS NOT NULL
            AND ${inboundRecord.createdAt} < ${startDateIso}::timestamptz
          UNION ALL
          -- 单货品出库
          SELECT ${outboundRecord.warehouse} AS warehouse, 0 AS in_qty, ${outboundRecord.quantity} AS out_qty
          FROM ${outboundRecord}
          WHERE ${outboundRecord.warehouse} IS NOT NULL
            AND ${outboundRecord.createdAt} < ${startDateIso}::timestamptz
          UNION ALL
          -- 多货品出库（items 展开）
          SELECT ${outboundRecord.warehouse} AS warehouse, 0 AS in_qty, (item->>'quantity')::int AS out_qty
          FROM ${outboundRecord}, jsonb_array_elements(${outboundRecord.items}) AS item
          WHERE ${outboundRecord.warehouse} IS NOT NULL
            AND ${outboundRecord.createdAt} < ${startDateIso}::timestamptz
        ) AS u
        GROUP BY u.warehouse
      ),
      daily_movement AS (
        SELECT
          DATE_TRUNC('day', u.created_at)::date AS day,
          u.warehouse,
          SUM(u.in_qty) AS in_qty,
          SUM(u.out_qty) AS out_qty
        FROM (
          -- 单货品入库
          SELECT ${inboundRecord.warehouse} AS warehouse, ${inboundRecord.quantity} AS in_qty, 0 AS out_qty, ${inboundRecord.createdAt} AS created_at
          FROM ${inboundRecord}
          WHERE ${inboundRecord.warehouse} IS NOT NULL
            AND ${inboundRecord.createdAt} >= ${startDateIso}::timestamptz
            AND ${inboundRecord.createdAt} <= ${endDateIso}::timestamptz
          UNION ALL
          -- 多货品入库（items 展开）
          SELECT ${inboundRecord.warehouse} AS warehouse, (item->>'quantity')::int AS in_qty, 0 AS out_qty, ${inboundRecord.createdAt} AS created_at
          FROM ${inboundRecord}, jsonb_array_elements(${inboundRecord.items}) AS item
          WHERE ${inboundRecord.warehouse} IS NOT NULL
            AND ${inboundRecord.createdAt} >= ${startDateIso}::timestamptz
            AND ${inboundRecord.createdAt} <= ${endDateIso}::timestamptz
          UNION ALL
          -- 单货品出库
          SELECT ${outboundRecord.warehouse} AS warehouse, 0 AS in_qty, ${outboundRecord.quantity} AS out_qty, ${outboundRecord.createdAt} AS created_at
          FROM ${outboundRecord}
          WHERE ${outboundRecord.warehouse} IS NOT NULL
            AND ${outboundRecord.createdAt} >= ${startDateIso}::timestamptz
            AND ${outboundRecord.createdAt} <= ${endDateIso}::timestamptz
          UNION ALL
          -- 多货品出库（items 展开）
          SELECT ${outboundRecord.warehouse} AS warehouse, 0 AS in_qty, (item->>'quantity')::int AS out_qty, ${outboundRecord.createdAt} AS created_at
          FROM ${outboundRecord}, jsonb_array_elements(${outboundRecord.items}) AS item
          WHERE ${outboundRecord.warehouse} IS NOT NULL
            AND ${outboundRecord.createdAt} >= ${startDateIso}::timestamptz
            AND ${outboundRecord.createdAt} <= ${endDateIso}::timestamptz
        ) AS u
        GROUP BY DATE_TRUNC('day', u.created_at)::date, u.warehouse
      ),
      daily_cumulative AS (
        SELECT
          ds.day,
          wl.warehouse_name AS warehouse,
          (
            COALESCE(os.opening_qty, 0) +
            COALESCE(SUM(COALESCE(dm.in_qty, 0) - COALESCE(dm.out_qty, 0)) OVER (
              PARTITION BY wl.warehouse_name ORDER BY ds.day
              ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
            ), 0)
          )::int AS quantity
        FROM date_series ds
        CROSS JOIN warehouse_list wl
        LEFT JOIN daily_movement dm
          ON dm.day = ds.day AND trim(dm.warehouse) = wl.warehouse_name
        LEFT JOIN opening_stock os
          ON os.warehouse = wl.warehouse_name
        ORDER BY ds.day, wl.warehouse_name
      )
      SELECT
        day::text AS date,
        warehouse,
        GREATEST(quantity, 0) AS quantity
      FROM daily_cumulative
      WHERE day >= ${startDateIso}::date
      ORDER BY day, warehouse
    `);

    return rows.map(row => ({
      date: row.date,
      warehouse: row.warehouse,
      quantity: Number(row.quantity) || 0,
    }));
  }

  async getInboundOutboundTrend(days: number = 14): Promise<{
    dates: string[];
    inbound: number[];
    outbound: number[];
  }> {
    const dates: string[] = [];
    const now = new Date();

    for (let i = days - 1; i >= 0; i--) {
      const date = new Date(now);
      date.setDate(date.getDate() - i);
      dates.push(date.toISOString().split('T')[0]);
    }

    const startDateIso = `${dates[0]}T00:00:00Z`;
    const endDateIso = `${dates[dates.length - 1]}T23:59:59Z`;

    const inboundRows = await this.db.execute<{ dateStr: string; total: number }>(sql`
      SELECT
        DATE_TRUNC('day', ${inboundRecord.createdAt})::date::text AS "dateStr",
        COALESCE(SUM(${inboundRecord.quantity} + COALESCE((SELECT SUM((item->>'quantity')::int) FROM jsonb_array_elements(${inboundRecord.items}) item), 0)), 0)::int AS total
      FROM ${inboundRecord}
      WHERE ${inboundRecord.createdAt} >= ${startDateIso}::timestamptz
        AND ${inboundRecord.createdAt} <= ${endDateIso}::timestamptz
      GROUP BY DATE_TRUNC('day', ${inboundRecord.createdAt})::date
      ORDER BY "dateStr"
    `);

    const outboundRows = await this.db.execute<{ dateStr: string; total: number }>(sql`
      SELECT
        DATE_TRUNC('day', ${outboundRecord.createdAt})::date::text AS "dateStr",
        COALESCE(SUM(${outboundRecord.quantity} + COALESCE((SELECT SUM((item->>'quantity')::int) FROM jsonb_array_elements(${outboundRecord.items}) item), 0)), 0)::int AS total
      FROM ${outboundRecord}
      WHERE ${outboundRecord.createdAt} >= ${startDateIso}::timestamptz
        AND ${outboundRecord.createdAt} <= ${endDateIso}::timestamptz
      GROUP BY DATE_TRUNC('day', ${outboundRecord.createdAt})::date
      ORDER BY "dateStr"
    `);

    const inboundMap = new Map<string, number>();
    for (const row of inboundRows) {
      inboundMap.set(row.dateStr, Number(row.total) || 0);
    }
    const outboundMap = new Map<string, number>();
    for (const row of outboundRows) {
      outboundMap.set(row.dateStr, Number(row.total) || 0);
    }

    const inbound: number[] = [];
    const outbound: number[] = [];
    for (const date of dates) {
      inbound.push(inboundMap.get(date) || 0);
      outbound.push(outboundMap.get(date) || 0);
    }

    return { dates, inbound, outbound };
  }

  async getAlertTrend(days: number = 30): Promise<{
    dates: string[];
    emergency: number[];
    overstock: number[];
  }> {
    const dates: string[] = [];
    const now = new Date();

    for (let i = days - 1; i >= 0; i--) {
      const date = new Date(now);
      date.setDate(date.getDate() - i);
      dates.push(date.toISOString().split('T')[0]);
    }

    const startDateIso = `${dates[0]}T00:00:00Z`;
    const endDateIso = `${dates[dates.length - 1]}T23:59:59Z`;

    const alertRows = await this.db.execute<{ dateStr: string; emergency: number; overstock: number }>(sql`
      SELECT
        DATE_TRUNC('day', ${alertRecord.createdAt})::date::text AS "dateStr",
        count(*) filter (where ${alertRecord.alertType} = 'emergency')::int AS emergency,
        count(*) filter (where ${alertRecord.alertType} = 'overstock')::int AS overstock
      FROM ${alertRecord}
      WHERE ${alertRecord.createdAt} >= ${startDateIso}::timestamptz
        AND ${alertRecord.createdAt} <= ${endDateIso}::timestamptz
      GROUP BY DATE_TRUNC('day', ${alertRecord.createdAt})::date
      ORDER BY "dateStr"
    `);

    const emergencyMap = new Map<string, number>();
    const overstockMap = new Map<string, number>();
    for (const row of alertRows) {
      emergencyMap.set(row.dateStr, Number(row.emergency) || 0);
      overstockMap.set(row.dateStr, Number(row.overstock) || 0);
    }

    const emergency: number[] = [];
    const overstock: number[] = [];
    for (const date of dates) {
      emergency.push(emergencyMap.get(date) || 0);
      overstock.push(overstockMap.get(date) || 0);
    }

    return { dates, emergency, overstock };
  }
}
