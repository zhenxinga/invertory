import { Injectable, Inject, Logger, NotFoundException, ConflictException, BadRequestException } from '@nestjs/common';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import * as sqliteSchema from '@server/database/sqlite/business.schema';
import { warehouse, product } from '@server/database/sqlite/business.schema';
import { LOCAL_DRIZZLE_DATABASE } from '@server/database/sqlite/tokens';
import { inventoryColumns } from '@shared/api.interface';
import { eq, desc, and, or, like, sql, count } from 'drizzle-orm';
import type {
  CreateWarehouseRequest,
  UpdateWarehouseRequest,
  WarehouseListParams,
  Warehouse,
} from '@shared/api.interface';

/** Escape LIKE/ILIKE wildcard characters in user input */
function escapeLikePattern(str: string): string {
  return str.replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_');
}

@Injectable()
export class WarehouseService {
  private readonly logger = new Logger(WarehouseService.name);

  constructor(
    @Inject(LOCAL_DRIZZLE_DATABASE) private readonly db: BetterSQLite3Database<typeof sqliteSchema>,
  ) {}

  async create(data: CreateWarehouseRequest, userId: string): Promise<Warehouse> {
    try {
      const areaNames = await this.getCurrentAreaNames();
      if (!areaNames.has(data.name.trim())) {
        throw new BadRequestException('仓库名称必须来自货品资产台账中的库房区域');
      }
      const [existing] = await this.db
        .select()
        .from(warehouse)
        .where(eq(warehouse.code, data.code));

      if (existing) {
        throw new ConflictException('仓库编码已存在');
      }

      if (data.isDefault) {
        await this.db
          .update(warehouse)
          .set({ isDefault: false })
          .where(eq(warehouse.isDefault, true));
      }

      const [record] = await this.db
        .insert(warehouse)
        .values({
          name: data.name,
          code: data.code,
          address: data.address || null,
          manager: data.manager || null,
          phone: data.phone || null,
          remark: data.remark || null,
          isDefault: data.isDefault || false,
        })
        .returning();

      return this.mapToWarehouse(record);
    } catch (error) {
      this.logger.error('创建仓库失败', error);
      throw error;
    }
  }

  async findAll(params: WarehouseListParams): Promise<{
    items: Warehouse[];
    total: number;
    page: number;
    pageSize: number;
  }> {
    try {
      await this.syncWarehouseAreas();
      const areaNames = await this.getCurrentAreaNames();
      const { page = 1, pageSize = 20, keyword } = params;
      const offset = (page - 1) * pageSize;

      const conditions = [];
      if (keyword) {
        const escaped = escapeLikePattern(keyword);
        const pattern = `%${escaped}%`;
        conditions.push(
          or(
            like(warehouse.name, pattern),
            like(warehouse.code, pattern),
          ),
        );
      }

      const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

      const allRecords = await (whereClause
        ? this.db.select().from(warehouse).where(whereClause)
        : this.db.select().from(warehouse));
      const currentRecords = allRecords.filter(record => areaNames.has(record.name));
      const records = currentRecords.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(offset, offset + pageSize);

      const items = records.map(record => this.mapToWarehouse(record));

      return {
        items,
        total: currentRecords.length,
        page,
        pageSize,
      };
    } catch (error) {
      this.logger.error('获取仓库列表失败', error);
      throw error;
    }
  }

  async findAllList(): Promise<Warehouse[]> {
    await this.syncWarehouseAreas();
    const areaNames = await this.getCurrentAreaNames();
    const records = await this.db
      .select()
      .from(warehouse)
      .orderBy(desc(warehouse.createdAt));

    return records.filter(record => areaNames.has(record.name)).map(record => this.mapToWarehouse(record));
  }

  async findOne(id: string): Promise<Warehouse> {
    try {
      const [record] = await this.db
        .select()
        .from(warehouse)
        .where(eq(warehouse.id, id));

      if (!record) {
        throw new NotFoundException('仓库不存在');
      }

      return this.mapToWarehouse(record);
    } catch (error) {
      this.logger.error('获取仓库详情失败', error);
      throw error;
    }
  }

  async findDefault(): Promise<Warehouse | null> {
    const [record] = await this.db
      .select()
      .from(warehouse)
      .where(eq(warehouse.isDefault, true));

    return record ? this.mapToWarehouse(record) : null;
  }

  async update(id: string, data: UpdateWarehouseRequest, userId?: string): Promise<Warehouse> {
    try {
      const [existing] = await this.db
        .select()
        .from(warehouse)
        .where(eq(warehouse.id, id));

      if (!existing) {
        throw new NotFoundException('仓库不存在');
      }

      if (data.code && data.code !== existing.code) {
        const [codeExists] = await this.db
          .select()
          .from(warehouse)
          .where(eq(warehouse.code, data.code));
        if (codeExists) {
          throw new ConflictException('仓库编码已存在');
        }
      }

      if (data.isDefault && !existing.isDefault) {
        await this.db
          .update(warehouse)
          .set({ isDefault: false })
          .where(eq(warehouse.isDefault, true));
      }

      const updateData: Partial<typeof warehouse.$inferInsert> = {};
      if (data.name !== undefined) updateData.name = data.name;
      if (data.code !== undefined) updateData.code = data.code;
      if (data.address !== undefined) updateData.address = data.address;
      if (data.manager !== undefined) updateData.manager = data.manager;
      if (data.phone !== undefined) updateData.phone = data.phone;
      if (data.remark !== undefined) updateData.remark = data.remark;
      if (data.isDefault !== undefined) updateData.isDefault = data.isDefault;

      const [record] = await this.db
        .update(warehouse)
        .set(updateData)
        .where(eq(warehouse.id, id))
        .returning();

      return this.mapToWarehouse(record);
    } catch (error) {
      this.logger.error('更新仓库失败', error);
      throw error;
    }
  }

  async remove(id: string): Promise<void> {
    try {
      const [existing] = await this.db
        .select()
        .from(warehouse)
        .where(eq(warehouse.id, id));

      if (!existing) {
        throw new NotFoundException('仓库不存在');
      }

      await this.db.delete(warehouse).where(eq(warehouse.id, id));
    } catch (error) {
      this.logger.error('删除仓库失败', error);
      throw error;
    }
  }

  private mapToWarehouse(record: typeof warehouse.$inferSelect): Warehouse {
    return {
      id: record.id,
      name: record.name,
      code: record.code,
      address: record.address || undefined,
      manager: record.manager || undefined,
      phone: record.phone || undefined,
      remark: record.remark || undefined,
      isDefault: record.isDefault || false,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
    };
  }

  /**
   * 仓库名称以货品资产台账中的“仓库区域”为准。
   * 分仓表仅保存仓库区域对应的编码、地址、负责人等扩展信息。
   */
  private async syncWarehouseAreas(): Promise<void> {
    const areaField = inventoryColumns[0];
    const jsonPath = '$."' + areaField + '"';
    const areaValue = sql<string>`trim(json_extract(${product.assetLedger}, ${jsonPath}))`;
    const rows = this.db.select({ name: areaValue }).from(product)
      .where(sql`json_extract(${product.assetLedger}, ${jsonPath}) IS NOT NULL AND trim(json_extract(${product.assetLedger}, ${jsonPath})) <> ''`)
      .all();

    for (const row of rows) {
      const name = row.name?.trim();
      if (!name) continue;
      const [existing] = await this.db.select().from(warehouse).where(eq(warehouse.name, name));
      if (existing) continue;

      const codeBase = `WH-${name.replace(/[^a-zA-Z0-9\u4e00-\u9fff]/g, '').slice(0, 12) || 'AREA'}`;
      let code = codeBase;
      let suffix = 1;
      while ((await this.db.select().from(warehouse).where(eq(warehouse.code, code))).length > 0) {
        code = `${codeBase}-${suffix++}`;
      }
      await this.db.insert(warehouse).values({ name, code, isDefault: false });
    }
  }

  private async getCurrentAreaNames(): Promise<Set<string>> {
    const areaField = inventoryColumns[0];
    const jsonPath = '$."' + areaField + '"';
    const areaValue = sql<string>`trim(json_extract(${product.assetLedger}, ${jsonPath}))`;
    const rows = this.db.select({ name: areaValue }).from(product)
      .where(sql`json_extract(${product.assetLedger}, ${jsonPath}) IS NOT NULL AND trim(json_extract(${product.assetLedger}, ${jsonPath})) <> ''`)
      .all();
    return new Set(rows.map(row => row.name?.trim()).filter(Boolean));
  }

  async findAreaNames(): Promise<string[]> {
    return [...(await this.getCurrentAreaNames())].sort((a, b) => a.localeCompare(b, 'zh-CN'));
  }
}
