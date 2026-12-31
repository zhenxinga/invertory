import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import * as sqliteSchema from '@server/database/sqlite/business.schema';
import { alertRecord, inboundRecord, outboundRecord, product, stockAdjustment, stocktakeItem, systemConfig } from '@server/database/sqlite/business.schema';
import { LOCAL_DRIZZLE_DATABASE } from '@server/database/sqlite/tokens';
import { assertProductsNotLockedByStocktake } from '@server/database/sqlite/inventory-lock';
import type {
  CreateProductRequest, Product, ProductListParams, ProductListResponse, ProductWarehouseStock,
  ProductWarehouseStockResponse, SellableDaysThresholdConfig, SellableStatus, UpdateProductRequest,
} from '@shared/api.interface';
import { inventoryColumns } from '@shared/api.interface';

type StoredProduct = typeof product.$inferSelect;
type ProductDatabase = BetterSQLite3Database<typeof sqliteSchema>;
type ProductTransaction = Parameters<Parameters<ProductDatabase['transaction']>[0]>[0];
type MovementRecord = { productId: string; quantity: number | null; warehouse: string | null; createdAt: string | null; items: Array<{ productId: string; quantity: number }> | null };

@Injectable()
export class ProductService {
  constructor(@Inject(LOCAL_DRIZZLE_DATABASE) private readonly db: ProductDatabase) {}

  private calculateSellableStatus(currentStock: number, config: SellableDaysThresholdConfig): SellableStatus {
    if (currentStock <= config.emergencyDays) return 'emergency';
    if (currentStock <= config.safeDays) return 'safe';
    if (currentStock <= config.overstockDays) return 'normal';
    return 'overstock';
  }

  private thresholds(rows: Array<{ configKey: string; configValue: string }>): SellableDaysThresholdConfig {
    const config: SellableDaysThresholdConfig = { emergencyDays: 50, safeDays: 55, overstockDays: 90 };
    for (const item of rows) {
      if (item.configKey === 'emergency_days') config.emergencyDays = Number.parseInt(item.configValue, 10) || 50;
      if (item.configKey === 'safe_days') config.safeDays = Number.parseInt(item.configValue, 10) || 55;
      if (item.configKey === 'overstock_days') config.overstockDays = Number.parseInt(item.configValue, 10) || 90;
    }
    return config;
  }

  async getThresholdConfig(): Promise<SellableDaysThresholdConfig> {
    return this.thresholds(this.db.select({ configKey: systemConfig.configKey, configValue: systemConfig.configValue }).from(systemConfig).all());
  }

  async create(data: CreateProductRequest, userId: string): Promise<Product> {
    if (data.currentStock !== undefined && (!Number.isSafeInteger(data.currentStock) || data.currentStock < 0)) throw new BadRequestException('当前库存必须是非负整数');
    const record = this.db.transaction((tx) => {
      const [duplicate] = tx.select({ id: product.id }).from(product).where(eq(product.code, data.code)).all();
      if (duplicate) throw new ConflictException('商品编码已存在');
      const config = this.thresholds(tx.select({ configKey: systemConfig.configKey, configValue: systemConfig.configValue }).from(systemConfig).all());
      const now = new Date().toISOString();
      const [created] = tx.insert(product).values({
        name: data.name, code: data.code, currentStock: data.currentStock ?? 0, safetyStock: data.safetyStock,
        sellableStatus: this.calculateSellableStatus(data.currentStock ?? 0, config),
        imageAttachment: data.imageAttachment ?? null, category: data.category ?? null, assetLedger: data.assetLedger ?? null,
        createdBy: userId, updatedBy: userId, createdAt: now, updatedAt: now,
      }).returning().all();
      this.refreshEmergencyAlert(tx, created, now);
      return created;
    }, { behavior: 'immediate' });
    return this.toProduct(record);
  }

  async findAll(params: ProductListParams): Promise<ProductListResponse> {
    const { page = 1, pageSize = 20, keyword, status, warehouse, sortField, sortOrder } = params;
    const products = this.db.select().from(product).all();
    const movementTimes = new Map<string, { received: number; shipped: number }>();
    if (status === 'received' || status === 'shipped') {
      const parseTime = (value: string | null | undefined): number => {
        if (!value) return 0;
        const normalized = /^\d{8}$/.test(value) ? `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}T00:00:00` : value;
        const parsed = Date.parse(normalized);
        return Number.isFinite(parsed) ? parsed : 0;
      };
      const movements: Array<{ record: MovementRecord; type: 'received' | 'shipped' }> = [
        ...this.db.select().from(inboundRecord).all().map(record => ({ record, type: 'received' as const })),
        ...this.db.select().from(outboundRecord).all().map(record => ({ record, type: 'shipped' as const })),
      ];
      for (const movement of movements) {
        const { record, type } = movement;
        const lines = record.items?.length ? record.items : [{ productId: record.productId, quantity: record.quantity ?? 0 }];
        const at = parseTime(record.createdAt);
        if (!at) continue;
        for (const line of lines) {
          if (line.quantity <= 0) continue;
          const previous = movementTimes.get(line.productId) || { received: 0, shipped: 0 };
          previous[type] = Math.max(previous[type], at);
          movementTimes.set(line.productId, previous);
        }
      }
    }
    const areaField = inventoryColumns[0];
    let filtered = products.filter((item) => {
      if (keyword) {
        const term = keyword.toLocaleLowerCase();
        const ledger = JSON.stringify(item.assetLedger || {}).toLocaleLowerCase();
        if (!item.name.toLocaleLowerCase().includes(term) && !item.code.toLocaleLowerCase().includes(term) && !ledger.includes(term)) return false;
      }
      if (warehouse && String(item.assetLedger?.[areaField] || '').trim() !== warehouse) return false;
      const deviceStatus = String(item.assetLedger?.[inventoryColumns[12]] || '').trim();
      if (status === 'transferred' && deviceStatus !== '\u8c03\u62e8') return false;
      if (status === 'received' || status === 'shipped') {
        // A device explicitly marked as transferred belongs only to the transfer filter.
        if (deviceStatus === '\u8c03\u62e8') return false;
        const toTime = (value: string): number => {
          if (!value) return 0;
          const normalized = /^\d{8}$/.test(value) ? `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}T00:00:00` : value;
          const parsed = Date.parse(normalized);
          return Number.isFinite(parsed) ? parsed : 0;
        };
        const ledgerReceivedAt = toTime(String(item.assetLedger?.[inventoryColumns[9]] || '').trim());
        const ledgerShippedAt = toTime(String(item.assetLedger?.[inventoryColumns[10]] || '').trim());
        const events = movementTimes.get(item.id) || { received: 0, shipped: 0 };
        const receivedAt = Math.max(events.received, ledgerReceivedAt);
        const shippedAt = Math.max(events.shipped, ledgerShippedAt);
        if (!receivedAt && !shippedAt) return false;
        const latestType = shippedAt >= receivedAt ? 'shipped' : 'received';
        if (latestType !== status) return false;
        if (status === 'received' && (item.currentStock ?? 0) <= 0) return false;
      }
      if (status && !['transferred', 'received', 'shipped'].includes(status) && item.sellableStatus !== status) return false;
      return true;
    });
    if (sortField === 'currentStock') {
      const direction = sortOrder === 'asc' ? 1 : -1;
      filtered.sort((a, b) => direction * ((a.currentStock ?? 0) - (b.currentStock ?? 0)) || a.id.localeCompare(b.id));
    } else {
      filtered.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id));
    }
    const total = filtered.length;
    return { items: filtered.slice((page - 1) * pageSize, page * pageSize).map((item) => this.toProduct(item)), total, page, pageSize };
  }

  async findAllList(): Promise<Product[]> {
    return this.db.select().from(product).orderBy(desc(product.createdAt)).all().map((item) => this.toProduct(item));
  }

  async findOne(id: string): Promise<Product> {
    const [record] = this.db.select().from(product).where(eq(product.id, id)).all();
    if (!record) throw new NotFoundException('商品不存在');
    return this.toProduct(record);
  }

  async findByIds(ids: string[]): Promise<Product[]> {
    if (!ids.length) return [];
    return this.db.select().from(product).where(inArray(product.id, ids)).all().map((item) => this.toProduct(item));
  }

  async update(id: string, data: UpdateProductRequest, userId?: string): Promise<Product> {
    if (data.currentStock !== undefined && (!Number.isSafeInteger(data.currentStock) || data.currentStock < 0)) throw new BadRequestException('当前库存必须是非负整数');
    const record = this.db.transaction((tx) => {
      const [existing] = tx.select().from(product).where(eq(product.id, id)).all();
      if (!existing) throw new NotFoundException('商品不存在');
      if (data.currentStock !== undefined) assertProductsNotLockedByStocktake(tx, [id]);
      if (data.code && data.code !== existing.code) {
        const [duplicate] = tx.select({ id: product.id }).from(product).where(eq(product.code, data.code)).all();
        if (duplicate) throw new ConflictException('商品编码已存在');
      }
      const config = this.thresholds(tx.select({ configKey: systemConfig.configKey, configValue: systemConfig.configValue }).from(systemConfig).all());
      const nextStock = data.currentStock ?? existing.currentStock ?? 0;
      const values: Partial<typeof product.$inferInsert> = {
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(data.code !== undefined ? { code: data.code } : {}),
        ...(data.currentStock !== undefined ? { currentStock: data.currentStock } : {}),
        ...(data.safetyStock !== undefined ? { safetyStock: data.safetyStock } : {}),
        ...(data.imageAttachment !== undefined ? { imageAttachment: data.imageAttachment } : {}),
        ...(data.assetLedger !== undefined ? { assetLedger: data.assetLedger } : {}),
        ...(data.category !== undefined ? { category: data.category } : {}),
        ...(data.currentStock !== undefined ? { sellableStatus: this.calculateSellableStatus(nextStock, config) } : {}),
        ...(userId ? { updatedBy: userId } : {}), updatedAt: new Date().toISOString(),
      };
      const [updated] = tx.update(product).set(values).where(eq(product.id, id)).returning().all();
      if (data.currentStock !== undefined || data.safetyStock !== undefined) this.refreshEmergencyAlert(tx, updated, new Date().toISOString());
      return updated;
    }, { behavior: 'immediate' });
    return this.toProduct(record);
  }

  async remove(id: string): Promise<void> {
    this.db.transaction((tx) => {
      const [existing] = tx.select({ id: product.id }).from(product).where(eq(product.id, id)).all();
      if (!existing) throw new NotFoundException('商品不存在');
      const [stocktakeHistory] = tx.select({ id: stocktakeItem.id }).from(stocktakeItem).where(eq(stocktakeItem.productId, id)).limit(1).all();
      const [adjustmentHistory] = tx.select({ id: stockAdjustment.id }).from(stockAdjustment).where(eq(stockAdjustment.productId, id)).limit(1).all();
      if (stocktakeHistory || adjustmentHistory) throw new ConflictException('商品存在盘点记录，不能删除');
      tx.delete(inboundRecord).where(eq(inboundRecord.productId, id)).run();
      tx.delete(outboundRecord).where(eq(outboundRecord.productId, id)).run();
      tx.delete(alertRecord).where(eq(alertRecord.productId, id)).run();
      tx.delete(product).where(eq(product.id, id)).run();
    }, { behavior: 'immediate' });
  }

  async removeBatch(ids: string[]): Promise<{ deleted: string[]; failed: { id: string; reason: string }[] }> {
    const uniqueIds = [...new Set((ids || []).filter(Boolean))];
    const deleted: string[] = [];
    const failed: { id: string; reason: string }[] = [];
    this.db.transaction((tx) => {
      for (const id of uniqueIds) {
        const [existing] = tx.select({ id: product.id }).from(product).where(eq(product.id, id)).all();
        if (!existing) { failed.push({ id, reason: '商品不存在' }); continue; }
        const [stocktakeHistory] = tx.select({ id: stocktakeItem.id }).from(stocktakeItem).where(eq(stocktakeItem.productId, id)).limit(1).all();
        const [adjustmentHistory] = tx.select({ id: stockAdjustment.id }).from(stockAdjustment).where(eq(stockAdjustment.productId, id)).limit(1).all();
        if (stocktakeHistory || adjustmentHistory) { failed.push({ id, reason: '商品存在盘点记录，不能删除' }); continue; }
        tx.delete(inboundRecord).where(eq(inboundRecord.productId, id)).run();
        tx.delete(outboundRecord).where(eq(outboundRecord.productId, id)).run();
        tx.delete(alertRecord).where(eq(alertRecord.productId, id)).run();
        tx.delete(product).where(eq(product.id, id)).run();
        deleted.push(id);
      }
    }, { behavior: 'immediate' });
    return { deleted, failed };
  }

  async getWarehouseStock(productId: string): Promise<ProductWarehouseStockResponse> {
    const [productData] = this.db.select().from(product).where(eq(product.id, productId)).all();
    if (!productData) throw new NotFoundException('商品不存在');
    const inbound = this.db.select().from(inboundRecord).all();
    const outbound = this.db.select().from(outboundRecord).all();
    const warehouseMap = new Map<string, ProductWarehouseStock>();
    const ledgerWarehouse = String(productData.assetLedger?.[inventoryColumns[0]] || '').trim();
    const hasMovement = (records: MovementRecord[]) => records.some((record) => record.productId === productId || (record.items || []).some((item) => item.productId === productId));
    if (ledgerWarehouse && !hasMovement(inbound) && !hasMovement(outbound)) {
      const stock = productData.currentStock ?? 0;
      warehouseMap.set(ledgerWarehouse, { warehouseId: ledgerWarehouse, warehouseName: ledgerWarehouse, inboundQuantity: stock, outboundQuantity: 0, currentStock: stock });
    }
    const aggregate = (records: MovementRecord[], direction: 'inboundQuantity' | 'outboundQuantity') => {
      for (const record of records) {
        const lines = record.items?.length ? record.items : [{ productId: record.productId, quantity: record.quantity }];
        const quantity = lines.filter((item) => item.productId === productId).reduce((sum, item) => sum + item.quantity, 0);
        if (!quantity) continue;
        const name = record.warehouse || '默认仓库';
        const current = warehouseMap.get(name) || { warehouseId: name, warehouseName: name, inboundQuantity: 0, outboundQuantity: 0, currentStock: 0 };
        current[direction] += quantity;
        current.currentStock = Math.max(0, current.inboundQuantity - current.outboundQuantity);
        warehouseMap.set(name, current);
      }
    };
    aggregate(inbound, 'inboundQuantity');
    aggregate(outbound, 'outboundQuantity');
    return { productId, productName: productData.name, productCode: productData.code, totalStock: productData.currentStock ?? 0, warehouses: [...warehouseMap.values()] };
  }

  async updateThresholdConfig(data: { emergencyDays?: number; safeDays?: number; overstockDays?: number }): Promise<SellableDaysThresholdConfig> {
    const values = [
      { key: 'emergency_days', value: String(data.emergencyDays ?? 50) },
      { key: 'safe_days', value: String(data.safeDays ?? 55) },
      { key: 'overstock_days', value: String(data.overstockDays ?? 90) },
    ];
    this.db.transaction((tx) => {
      const now = new Date().toISOString();
      for (const item of values) {
        const [existing] = tx.select({ id: systemConfig.id }).from(systemConfig).where(eq(systemConfig.configKey, item.key)).all();
        if (existing) tx.update(systemConfig).set({ configValue: item.value, description: `${item.key} threshold`, updatedAt: now }).where(eq(systemConfig.id, existing.id)).run();
        else tx.insert(systemConfig).values({ configKey: item.key, configValue: item.value, description: `${item.key} threshold`, createdAt: now, updatedAt: now }).run();
      }
    }, { behavior: 'immediate' });
    return { emergencyDays: data.emergencyDays ?? 50, safeDays: data.safeDays ?? 55, overstockDays: data.overstockDays ?? 90 };
  }

  private refreshEmergencyAlert(tx: ProductTransaction, item: StoredProduct, now: string): void {
    const currentStock = item.currentStock ?? 0;
    const safetyStock = item.safetyStock ?? 0;
    const active = tx.select({ id: alertRecord.id }).from(alertRecord).where(and(
      eq(alertRecord.productId, item.id), inArray(alertRecord.alertType, ['emergency', 'low_stock', 'out_of_stock']), eq(alertRecord.isHandled, false),
    )).all();
    if (currentStock < safetyStock) {
      const values = { productName: item.name, currentStock, safetyStock, shortAmount: safetyStock - currentStock, updatedAt: now };
      const [primary, ...duplicates] = active;
      if (primary) tx.update(alertRecord).set({ ...values, alertType: 'emergency' }).where(eq(alertRecord.id, primary.id)).run();
      else tx.insert(alertRecord).values({ productId: item.id, alertType: 'emergency', ...values, createdAt: now }).run();
      for (const duplicate of duplicates) tx.update(alertRecord).set({ isHandled: true, handledAt: now, updatedAt: now }).where(eq(alertRecord.id, duplicate.id)).run();
    } else {
      for (const existing of active) tx.update(alertRecord).set({ isHandled: true, handledAt: now, updatedAt: now }).where(eq(alertRecord.id, existing.id)).run();
    }
  }

  private toProduct(record: StoredProduct): Product {
    return {
      id: record.id, name: record.name, code: record.code, currentStock: record.currentStock ?? 0,
      safetyStock: record.safetyStock ?? 0, imageAttachment: record.imageAttachment,
      assetLedger: record.assetLedger, category: record.category, createdAt: record.createdAt, updatedAt: record.updatedAt,
    };
  }
}
