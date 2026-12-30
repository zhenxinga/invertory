import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import * as sqliteSchema from '@server/database/sqlite/business.schema';
import { alertRecord, product } from '@server/database/sqlite/business.schema';
import { LOCAL_DRIZZLE_DATABASE } from '@server/database/sqlite/tokens';
import type {
  AlertListParams, AlertListResponse, AlertRecord, AlertStatistics, AlertType,
  HandleAlertRequest, HighFrequencyAlertProduct, UpdateAlertStatusRequest,
} from '@shared/api.interface';

@Injectable()
export class AlertService {
  constructor(@Inject(LOCAL_DRIZZLE_DATABASE) private readonly db: BetterSQLite3Database<typeof sqliteSchema>) {}

  async createFromProductStock(productId: string): Promise<AlertRecord | null> {
    const [item] = this.db.select().from(product).where(eq(product.id, productId)).all();
    if (!item) return null;
    const currentStock = item.currentStock ?? 0;
    const safetyStock = item.safetyStock ?? 0;
    if (currentStock >= safetyStock) return null;
    const existing = this.db.select().from(alertRecord).where(and(
      eq(alertRecord.productId, productId), inArray(alertRecord.alertType, ['emergency', 'low_stock', 'out_of_stock']), eq(alertRecord.isHandled, false),
    )).orderBy(desc(alertRecord.createdAt)).all();
    const now = new Date().toISOString();
    const values = { productName: item.name, alertType: 'emergency', currentStock, safetyStock, shortAmount: safetyStock - currentStock, updatedAt: now } as const;
    const [primary, ...duplicates] = existing;
    let record: typeof alertRecord.$inferSelect;
    if (primary) {
      [record] = this.db.update(alertRecord).set(values).where(eq(alertRecord.id, primary.id)).returning().all();
      for (const duplicate of duplicates) this.db.update(alertRecord).set({ isHandled: true, handledAt: now, updatedAt: now }).where(eq(alertRecord.id, duplicate.id)).run();
    } else {
      [record] = this.db.insert(alertRecord).values({ productId, ...values, createdAt: now }).returning().all();
    }
    return this.mapToAlertRecord(record);
  }

  async findAll(params: AlertListParams): Promise<AlertListResponse> {
    const { page = 1, pageSize = 20, alertType, isHandled, isRead, unreadOnly, startDate, endDate } = params;
    let records = this.db.select().from(alertRecord).all().filter((record) => {
      if (alertType && record.alertType !== alertType) return false;
      if (isHandled !== undefined && record.isHandled !== isHandled) return false;
      if (isRead !== undefined && record.isRead !== isRead) return false;
      if (unreadOnly && record.isRead) return false;
      if (startDate && record.createdAt < new Date(startDate).toISOString()) return false;
      if (endDate && record.createdAt > new Date(endDate).toISOString()) return false;
      return true;
    });
    records.sort((a, b) => (a.currentStock ?? 0) - (b.currentStock ?? 0) || a.createdAt.localeCompare(b.createdAt));
    const total = records.length;
    records = records.slice((page - 1) * pageSize, page * pageSize);
    return { items: records.map((record) => this.mapToAlertRecord(record)), total, page, pageSize };
  }

  async findOne(id: string): Promise<AlertRecord> {
    const [record] = this.db.select().from(alertRecord).where(eq(alertRecord.id, id)).all();
    if (!record) throw new NotFoundException('预警记录不存在');
    return this.mapToAlertRecord(record);
  }

  async updateStatus(id: string, data: UpdateAlertStatusRequest): Promise<AlertRecord> {
    const [existing] = this.db.select({ id: alertRecord.id }).from(alertRecord).where(eq(alertRecord.id, id)).all();
    if (!existing) throw new NotFoundException('预警记录不存在');
    const now = new Date().toISOString();
    const [record] = this.db.update(alertRecord).set({
      ...(data.isRead !== undefined ? { isRead: data.isRead } : {}),
      ...(data.isHandled !== undefined ? { isHandled: data.isHandled, ...(data.isHandled ? { handledAt: now } : {}) } : {}),
      updatedAt: now,
    }).where(eq(alertRecord.id, id)).returning().all();
    return this.mapToAlertRecord(record);
  }

  markAsRead(id: string): Promise<AlertRecord> { return this.updateStatus(id, { isRead: true }); }
  markAsHandled(id: string): Promise<AlertRecord> { return this.updateStatus(id, { isHandled: true }); }
  handleAlert(id: string, data: HandleAlertRequest): Promise<AlertRecord> { return this.updateStatus(id, { isHandled: data.isHandled }); }

  async getStatistics(): Promise<AlertStatistics> {
    const alerts = this.db.select().from(alertRecord).all();
    const now = new Date();
    const firstDay = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
    const handled = alerts.filter((record) => record.isHandled).length;
    return {
      totalCount: alerts.length,
      pendingCount: alerts.filter((record) => !record.isHandled).length,
      emergencyCount: alerts.filter((record) => record.alertType === 'emergency').length,
      overstockCount: alerts.filter((record) => record.alertType === 'overstock').length,
      thisMonthCount: alerts.filter((record) => record.createdAt >= firstDay).length,
      handledCount: handled,
      handleRate: alerts.length ? Math.round((handled / alerts.length) * 100) : 0,
    };
  }

  async getHighFrequencyAlerts(limit: number): Promise<HighFrequencyAlertProduct[]> {
    return this.db.select({ productId: product.id, productName: product.name, currentStock: product.currentStock })
      .from(product).orderBy(asc(product.currentStock), asc(product.name)).limit(limit).all()
      .map((item) => ({ productId: item.productId, productName: item.productName, alertCount: Number(item.currentStock || 0), lastAlertAt: new Date().toISOString() }));
  }

  async getNotificationSettings(_userId: string): Promise<{ email: boolean; inApp: boolean; emergencyOnly: boolean }> {
    return { email: true, inApp: true, emergencyOnly: false };
  }

  async saveNotificationSettings(_userId: string, data: unknown): Promise<unknown> { return data; }
  async migrateLocalStorage(_userId: string, _data: unknown): Promise<{ success: boolean; migrated: number }> { return { success: true, migrated: 0 }; }

  async syncAlertsFromProducts(): Promise<void> {
    this.db.transaction((tx) => {
      const products = tx.select().from(product).all();
      const active = tx.select().from(alertRecord).where(and(inArray(alertRecord.alertType, ['emergency', 'low_stock', 'out_of_stock']), eq(alertRecord.isHandled, false))).all();
      const activeByProduct = new Map<string, (typeof active)[number][]>();
      for (const item of active) activeByProduct.set(item.productId, [...(activeByProduct.get(item.productId) || []), item]);
      const now = new Date().toISOString();
      for (const item of products) {
        const currentStock = item.currentStock ?? 0;
        const safetyStock = item.safetyStock ?? 0;
        const existing = activeByProduct.get(item.id) || [];
        if (currentStock < safetyStock) {
          const values = { productName: item.name, alertType: 'emergency', currentStock, safetyStock, shortAmount: safetyStock - currentStock, updatedAt: now };
          const [primary, ...duplicates] = existing;
          if (primary) tx.update(alertRecord).set(values).where(eq(alertRecord.id, primary.id)).run();
          else tx.insert(alertRecord).values({ productId: item.id, ...values, createdAt: now }).run();
          for (const duplicate of duplicates) tx.update(alertRecord).set({ isHandled: true, handledAt: now, updatedAt: now }).where(eq(alertRecord.id, duplicate.id)).run();
        } else {
          for (const record of existing) tx.update(alertRecord).set({ isHandled: true, handledAt: now, updatedAt: now }).where(eq(alertRecord.id, record.id)).run();
        }
      }
    }, { behavior: 'immediate' });
  }

  async getInventorySummary() {
    const products = this.db.select().from(product).all();
    const groups = new Map<string, { skuCode: string; productName: string; totalCount: number; availableCount: number; safetyStock: number; productIds: string[] }>();
    for (const item of products) {
      const key = item.code || item.name;
      const group = groups.get(key) || { skuCode: item.code, productName: item.name, totalCount: 0, availableCount: 0, safetyStock: 0, productIds: [] };
      group.totalCount += 1;
      group.availableCount += Math.max(0, item.currentStock ?? 0);
      group.safetyStock = Math.max(group.safetyStock, item.safetyStock ?? 0);
      group.productIds.push(item.id);
      groups.set(key, group);
    }
    return [...groups.values()].map((group) => ({
      ...group, shortage: Math.max(0, group.safetyStock - group.availableCount),
      alertStatus: group.availableCount === 0 ? 'out_of_stock' : group.availableCount < group.safetyStock ? 'low_stock' : 'normal',
    })).sort((a, b) => a.availableCount - b.availableCount);
  }

  async remove(id: string): Promise<void> {
    const [existing] = this.db.select({ id: alertRecord.id }).from(alertRecord).where(eq(alertRecord.id, id)).all();
    if (!existing) throw new NotFoundException('预警记录不存在');
    this.db.delete(alertRecord).where(eq(alertRecord.id, id)).run();
  }

  async getAlertStats(): Promise<{ total: number; unread: number; unhandled: number; emergency: number; overstock: number }> {
    const alerts = this.db.select().from(alertRecord).all();
    return {
      total: alerts.length, unread: alerts.filter((item) => !item.isRead).length,
      unhandled: alerts.filter((item) => !item.isHandled).length,
      emergency: alerts.filter((item) => item.alertType === 'emergency').length,
      overstock: alerts.filter((item) => item.alertType === 'overstock').length,
    };
  }

  async checkAllProductsAndCreateAlerts(): Promise<number> {
    return this.db.transaction((tx) => {
      const groups = new Map<string, { representative: typeof product.$inferSelect; current: number; safety: number }>();
      for (const item of tx.select().from(product).all()) {
        const key = item.code || item.name;
        const group = groups.get(key) || { representative: item, current: 0, safety: 0 };
        group.current += Math.max(0, item.currentStock ?? 0);
        group.safety = Math.max(group.safety, item.safetyStock ?? 0);
        groups.set(key, group);
      }
      const active = tx.select().from(alertRecord).where(and(inArray(alertRecord.alertType, ['emergency', 'low_stock', 'out_of_stock']), eq(alertRecord.isHandled, false))).all();
      const activeByProduct = new Map<string, (typeof active)[number][]>();
      for (const item of active) activeByProduct.set(item.productId, [...(activeByProduct.get(item.productId) || []), item]);
      const now = new Date().toISOString();
      let created = 0;
      for (const group of groups.values()) {
        const item = group.representative;
        const existing = activeByProduct.get(item.id) || [];
        if (group.current < group.safety) {
          const values = { productName: item.name, alertType: 'emergency', currentStock: group.current, safetyStock: group.safety, shortAmount: group.safety - group.current, updatedAt: now };
          const [primary, ...duplicates] = existing;
          if (primary) tx.update(alertRecord).set(values).where(eq(alertRecord.id, primary.id)).run();
          else {
            tx.insert(alertRecord).values({ productId: item.id, ...values, createdAt: now }).run();
            created += 1;
          }
          for (const duplicate of duplicates) tx.update(alertRecord).set({ isHandled: true, handledAt: now, updatedAt: now }).where(eq(alertRecord.id, duplicate.id)).run();
        } else {
          for (const record of existing) tx.update(alertRecord).set({ isHandled: true, handledAt: now, updatedAt: now }).where(eq(alertRecord.id, record.id)).run();
        }
      }
      return created;
    }, { behavior: 'immediate' });
  }

  private mapToAlertRecord(record: typeof alertRecord.$inferSelect): AlertRecord {
    return {
      id: record.id, productId: record.productId, productName: record.productName,
      alertType: record.alertType as AlertType, currentStock: record.currentStock ?? 0,
      safetyStock: record.safetyStock ?? 0, shortAmount: record.shortAmount ?? 0,
      isRead: record.isRead ?? false, isHandled: record.isHandled ?? false,
      handledAt: record.handledAt || undefined, createdAt: record.createdAt, updatedAt: record.updatedAt,
    };
  }
}
