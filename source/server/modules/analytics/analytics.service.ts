import { Inject, Injectable } from '@nestjs/common';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import * as sqliteSchema from '@server/database/sqlite/business.schema';
import { alertRecord, inboundRecord, outboundRecord, product } from '@server/database/sqlite/business.schema';
import { LOCAL_DRIZZLE_DATABASE } from '@server/database/sqlite/tokens';
import type { AnalyticsData, AnalyticsParams } from '@shared/api.interface';
import { inventoryColumns } from '@shared/api.interface';

type MovementItem = { productId?: string; quantity?: number };
type MovementRecord = {
  productId: string;
  quantity: number | null;
  items: MovementItem[] | null;
  warehouse: string | null;
  createdAt: string;
};

@Injectable()
export class AnalyticsService {
  constructor(
    @Inject(LOCAL_DRIZZLE_DATABASE) private readonly db: BetterSQLite3Database<typeof sqliteSchema>,
  ) {}

  private dateSeries(days: number): string[] {
    const dates: string[] = [];
    const now = new Date();
    for (let i = days - 1; i >= 0; i--) {
      const date = new Date(now);
      date.setDate(date.getDate() - i);
      dates.push(date.toISOString().slice(0, 10));
    }
    return dates;
  }

  private itemQuantity(items: MovementItem[] | null | undefined): number {
    return (items ?? []).reduce((total, item) => total + (Number(item.quantity) || 0), 0);
  }

  private movementTotal(record: MovementRecord): number {
    return (Number(record.quantity) || 0) + this.itemQuantity(record.items);
  }

  async getAnalyticsData(params?: AnalyticsParams): Promise<AnalyticsData> {
    const { startDate, endDate } = params || {};
    const days = startDate && endDate
      ? Math.max(1, Math.floor((new Date(endDate).getTime() - new Date(startDate).getTime()) / 86_400_000) + 1)
      : 30;

    const [stockQuantityTrend, inOutboundTrend, warehouseStockTrend] = await Promise.all([
      this.getStockQuantityTrendData(days),
      this.getInOutboundTrendData(days),
      this.getWarehouseStockTrendData(days),
    ]);

    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
    const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999).toISOString();
    const [inboundRows, outboundRows, alerts] = await Promise.all([
      this.db.select().from(inboundRecord),
      this.db.select().from(outboundRecord),
      this.db.select().from(alertRecord),
    ]);
    const inMonth = (createdAt: string) => createdAt >= monthStart && createdAt <= monthEnd;
    const monthlyInbound = inboundRows.reduce((sum, row) => {
      if (!inMonth(row.createdAt)) return sum;
      const items = row.items ?? [];
      return sum + (items.length ? this.itemQuantity(items) : row.quantity);
    }, 0);
    const monthlyOutbound = outboundRows.reduce((sum, row) => {
      if (!inMonth(row.createdAt)) return sum;
      const items = row.items ?? [];
      return sum + (items.length ? this.itemQuantity(items) : row.quantity);
    }, 0);
    const handledAlerts = alerts.filter((alert) => alert.isHandled).length;

    return {
      stockQuantityTrend,
      inOutboundTrend,
      monthlyInbound,
      monthlyOutbound,
      alertHandleRate: alerts.length ? Math.round((handledAlerts / alerts.length) * 100) : 100,
      warehouseStockTrend,
    };
  }

  private async getStockQuantityTrendData(days: number): Promise<{ date: string; quantity: number }[]> {
    const [products, inboundRows, outboundRows] = await Promise.all([
      this.db.select().from(product),
      this.db.select().from(inboundRecord),
      this.db.select().from(outboundRecord),
    ]);
    const productIds = new Set(products.map((item) => item.id));
    const currentValue = products.reduce((sum, item) => sum + (item.currentStock ?? 0), 0);
    const dates = this.dateSeries(days);
    const start = `${dates[0]}T00:00:00.000Z`;
    const end = `${dates[dates.length - 1]}T23:59:59.999Z`;
    const inboundByDate = new Map<string, number>();
    const outboundByDate = new Map<string, number>();

    const accumulate = (records: MovementRecord[], map: Map<string, number>) => {
      for (const record of records) {
        if (record.createdAt < start || record.createdAt > end) continue;
        const day = record.createdAt.slice(0, 10);
        if (productIds.has(record.productId)) map.set(day, (map.get(day) ?? 0) + (Number(record.quantity) || 0));
        for (const item of record.items ?? []) {
          if (item.productId && productIds.has(item.productId)) map.set(day, (map.get(day) ?? 0) + (Number(item.quantity) || 0));
        }
      }
    };
    accumulate(inboundRows, inboundByDate);
    accumulate(outboundRows, outboundByDate);

    let cumulativeNetFromToday = 0;
    const result: { date: string; quantity: number }[] = [];
    for (let i = dates.length - 1; i >= 0; i--) {
      const date = dates[i];
      result.push({ date, quantity: Math.round(Math.max(0, currentValue - cumulativeNetFromToday)) });
      cumulativeNetFromToday += (inboundByDate.get(date) ?? 0) - (outboundByDate.get(date) ?? 0);
    }
    return result.reverse();
  }

  private async getInOutboundTrendData(days: number): Promise<{ date: string; inbound: number; outbound: number }[]> {
    const dates = this.dateSeries(days);
    const start = `${dates[0]}T00:00:00.000Z`;
    const end = `${dates[dates.length - 1]}T23:59:59.999Z`;
    const [inboundRows, outboundRows] = await Promise.all([
      this.db.select().from(inboundRecord),
      this.db.select().from(outboundRecord),
    ]);
    const summarize = (records: MovementRecord[]) => {
      const totals = new Map<string, number>();
      for (const record of records) {
        if (record.createdAt < start || record.createdAt > end) continue;
        const day = record.createdAt.slice(0, 10);
        totals.set(day, (totals.get(day) ?? 0) + this.movementTotal(record));
      }
      return totals;
    };
    const inbound = summarize(inboundRows);
    const outbound = summarize(outboundRows);
    return dates.map((date) => ({ date, inbound: inbound.get(date) ?? 0, outbound: outbound.get(date) ?? 0 }));
  }

  private async getWarehouseStockTrendData(days: number): Promise<{ date: string; warehouse: string; quantity: number }[]> {
    const dates = this.dateSeries(days);
    const start = `${dates[0]}T00:00:00.000Z`;
    const end = `${dates[dates.length - 1]}T23:59:59.999Z`;
    const [products, inboundRows, outboundRows] = await Promise.all([
      this.db.select().from(product),
      this.db.select().from(inboundRecord),
      this.db.select().from(outboundRecord),
    ]);
    const areaField = inventoryColumns[0];
    const warehouseOf = (assetLedger: Record<string, unknown> | null | undefined) => String(assetLedger?.[areaField] ?? '').trim();
    const warehouses = new Set<string>();
    const opening = new Map<string, number>();
    const daily = new Map<string, number>();
    for (const item of products) {
      const name = warehouseOf(item.assetLedger as Record<string, unknown> | null);
      if (!name) continue;
      warehouses.add(name);
      opening.set(name, (opening.get(name) ?? 0) + (item.currentStock ?? 0));
    }

    const addMovement = (records: MovementRecord[], direction: 1 | -1) => {
      for (const record of records) {
        const name = String(record.warehouse ?? '').trim();
        if (!name || record.createdAt < start || record.createdAt > end) continue;
        warehouses.add(name);
        const amounts = [Number(record.quantity) || 0, ...(record.items ?? []).map((item) => Number(item.quantity) || 0)];
        const total = amounts.reduce((sum, amount) => sum + amount, 0) * direction;
        // Reverse movements in the selected window from today's stock to derive the window opening.
        opening.set(name, (opening.get(name) ?? 0) - total);
        const key = `${record.createdAt.slice(0, 10)}\u0000${name}`;
        daily.set(key, (daily.get(key) ?? 0) + total);
      }
    };
    addMovement(inboundRows, 1);
    addMovement(outboundRows, -1);

    const result: { date: string; warehouse: string; quantity: number }[] = [];
    for (const name of [...warehouses].sort((a, b) => a.localeCompare(b))) {
      let quantity = opening.get(name) ?? 0;
      for (const date of dates) {
        quantity += daily.get(`${date}\u0000${name}`) ?? 0;
        result.push({ date, warehouse: name, quantity: Math.max(0, quantity) });
      }
    }
    return result.sort((a, b) => a.date.localeCompare(b.date) || a.warehouse.localeCompare(b.warehouse));
  }

  async getInboundOutboundTrend(days = 14): Promise<{ dates: string[]; inbound: number[]; outbound: number[] }> {
    const rows = await this.getInOutboundTrendData(days);
    return { dates: rows.map((row) => row.date), inbound: rows.map((row) => row.inbound), outbound: rows.map((row) => row.outbound) };
  }

  async getAlertTrend(days = 30): Promise<{ dates: string[]; emergency: number[]; overstock: number[] }> {
    const dates = this.dateSeries(days);
    const start = `${dates[0]}T00:00:00.000Z`;
    const end = `${dates[dates.length - 1]}T23:59:59.999Z`;
    const alerts = await this.db.select().from(alertRecord);
    const emergency = new Map<string, number>();
    const overstock = new Map<string, number>();
    for (const alert of alerts) {
      if (alert.createdAt < start || alert.createdAt > end) continue;
      const date = alert.createdAt.slice(0, 10);
      if (alert.alertType === 'emergency') emergency.set(date, (emergency.get(date) ?? 0) + 1);
      if (alert.alertType === 'overstock') overstock.set(date, (overstock.get(date) ?? 0) + 1);
    }
    return { dates, emergency: dates.map((date) => emergency.get(date) ?? 0), overstock: dates.map((date) => overstock.get(date) ?? 0) };
  }
}
