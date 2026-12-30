import { BadRequestException, Body, Controller, Get, Injectable, Module, OnModuleDestroy, OnModuleInit, Param, Patch, Put, Inject } from '@nestjs/common';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { and, eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import * as sqliteSchema from '@server/database/sqlite/business.schema';
import { automationConfig, product, stocktakeItem, stocktakeOrder } from '@server/database/sqlite/business.schema';
import { LOCAL_DRIZZLE_DATABASE } from '@server/database/sqlite/tokens';
import { NeedLogin, CanRole } from '../../auth/local-auth.decorators';

const STATE_ID = 'inventory_group_alert_state';
type GroupAlertRule = {
  warehouse: string; category: string; model: string; unit: string; owner: string;
  enabled: boolean; zeroAlert: boolean; lower: number; upper: number | null; countDays: number | null;
};
type GroupAlertEvent = Record<string, any> & { id: string; key: string; kind: string; isRead: boolean; resolvedAt?: string };
type GroupAlertState = { rules: Record<string, GroupAlertRule>; events: GroupAlertEvent[] };

@Injectable()
export class GroupAlertService implements OnModuleInit, OnModuleDestroy {
  private timer?: ReturnType<typeof setInterval>;

  constructor(@Inject(LOCAL_DRIZZLE_DATABASE) private readonly db: BetterSQLite3Database<typeof sqliteSchema>) {}

  onModuleInit() {
    const [existing] = this.db.select({ id: automationConfig.id }).from(automationConfig).where(eq(automationConfig.id, STATE_ID)).all();
    if (!existing) this.db.insert(automationConfig).values({ id: STATE_ID, configKey: STATE_ID, configValue: { rules: {}, events: [] } }).run();
    this.timer = setInterval(() => { void this.snapshot().catch((error) => console.error('Group alert snapshot failed', error)); }, 15000);
  }

  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }

  async snapshot(change?: { key?: string; rule?: GroupAlertRule; read?: string }) {
    return this.db.transaction((tx) => {
      let [stateRecord] = tx.select().from(automationConfig).where(eq(automationConfig.id, STATE_ID)).all();
      if (!stateRecord) {
        tx.insert(automationConfig).values({ id: STATE_ID, configKey: STATE_ID, configValue: { rules: {}, events: [] } }).run();
        [stateRecord] = tx.select().from(automationConfig).where(eq(automationConfig.id, STATE_ID)).all();
      }
      const state = stateRecord.configValue as GroupAlertState;
      state.rules ||= {};
      state.events ||= [];
      if (change?.rule && change.key) state.rules[change.key] = change.rule;
      if (change?.read) {
        const event = state.events.find((item) => item.id === change.read);
        if (event) event.isRead = true;
      }

      const products = tx.select().from(product).all();
      const completedItems = tx.select({ productId: stocktakeItem.productId, reviewedAt: stocktakeOrder.reviewedAt, approvedAt: stocktakeOrder.approvedAt })
        .from(stocktakeItem).innerJoin(stocktakeOrder, eq(stocktakeItem.stocktakeId, stocktakeOrder.id))
        .where(and(eq(stocktakeOrder.status, 'completed'))).all();
      const counted = new Map<string, string>();
      for (const item of completedItems) {
        const at = item.reviewedAt || item.approvedAt;
        if (at && (!counted.has(item.productId) || counted.get(item.productId)! < at)) counted.set(item.productId, at);
      }

      const groups = new Map<string, any>();
      for (const item of products) {
        const ledger = (item.assetLedger || {}) as Record<string, string | undefined>;
        const dims = [
          ledger['库房区域']?.trim() || ledger['在库区域']?.trim() || '',
          ledger['资产类别']?.trim() || ledger['资产类型']?.trim() || item.category || '',
          ledger['资产型号']?.trim() || item.name || '',
          ledger['单位']?.trim() || ledger['计量单位']?.trim() || '',
        ];
        const key = JSON.stringify(dims);
        const group = groups.get(key) || { key, warehouse: dims[0], category: dims[1], model: dims[2], unit: dims[3], quantity: 0, items: [] };
        group.quantity += item.currentStock ?? 0;
        group.items.push({ id: item.id, code: item.code, name: item.name, quantity: item.currentStock ?? 0, countedAt: counted.get(item.id) || null });
        groups.set(key, group);
      }
      for (const [key, rule] of Object.entries(state.rules)) {
        if (!groups.has(key)) groups.set(key, { key, warehouse: rule.warehouse, category: rule.category, model: rule.model, unit: rule.unit, quantity: 0, items: [] });
      }

      const now = new Date().toISOString();
      for (const group of groups.values()) {
        const rule = state.rules[group.key];
        group.rule = rule || null;
        group.status = !rule?.enabled ? 'normal'
          : group.quantity === 0 && rule.zeroAlert ? 'out_of_stock'
            : group.quantity < rule.lower ? 'low_stock'
              : rule.upper !== null && group.quantity > rule.upper ? 'overstock' : 'normal';
        group.amount = group.status === 'overstock' ? group.quantity - rule.upper : rule ? Math.max(0, rule.lower - group.quantity) : 0;
        group.overdueCount = rule?.enabled && rule.countDays
          ? group.items.filter((item: any) => !item.countedAt || Date.now() - new Date(item.countedAt).getTime() > rule.countDays! * 86_400_000).length
          : 0;
        for (const kind of ['inventory', 'stocktake']) {
          const active = kind === 'inventory' ? group.status !== 'normal' : group.overdueCount > 0;
          const type = kind === 'inventory' ? group.status : 'overdue';
          let event = state.events.find((item) => item.key === group.key && item.kind === kind && !item.resolvedAt);
          if (active) {
            if (!event) {
              event = { id: randomUUID(), key: group.key, kind, createdAt: now, isRead: false };
              state.events.push(event);
            }
            if (event.type && event.type !== type) event.isRead = false;
            Object.assign(event, {
              warehouse: group.warehouse, category: group.category, model: group.model, type,
              quantity: group.quantity, amount: group.amount, overdueCount: group.overdueCount,
              owner: rule?.owner, lower: rule?.lower, upper: rule?.upper, unit: group.unit, updatedAt: now,
            });
          } else if (event) event.resolvedAt = now;
        }
      }
      for (const event of state.events) if (!groups.has(event.key) && !event.resolvedAt) event.resolvedAt = now;
      tx.update(automationConfig).set({ configValue: state, updatedAt: now }).where(eq(automationConfig.id, STATE_ID)).run();
      return { groups: [...groups.values()], events: state.events.slice().reverse() };
    }, { behavior: 'immediate' });
  }

  save(body: any) {
    if (!body || !['warehouse', 'category', 'model', 'unit', 'owner'].every((key) => typeof body[key] === 'string') ||
      !body.warehouse.trim() || !body.category.trim() || !body.model.trim() || typeof body.enabled !== 'boolean' || typeof body.zeroAlert !== 'boolean' ||
      !Number.isInteger(body.lower) || body.lower < 0 || (body.upper !== null && (!Number.isInteger(body.upper) || body.upper < body.lower)) ||
      (body.countDays !== null && (!Number.isInteger(body.countDays) || body.countDays <= 0))) {
      throw new BadRequestException('请填写仓库、类别、型号及有效阈值，上限不得低于下限');
    }
    const rule = Object.fromEntries(['warehouse', 'category', 'model', 'unit', 'owner', 'enabled', 'zeroAlert', 'lower', 'upper', 'countDays']
      .map((key) => [key, typeof body[key] === 'string' ? body[key].trim() : body[key]])) as GroupAlertRule;
    return this.snapshot({ key: JSON.stringify([rule.warehouse, rule.category, rule.model, rule.unit]), rule });
  }
}

@Controller('api/group-alerts')
@NeedLogin()
class GroupAlertController {
  constructor(private readonly service: GroupAlertService) {}
  @Get() list() { return this.service.snapshot(); }
  @Put('rules') @CanRole(['role_admin']) save(@Body() body: any) { return this.service.save(body); }
  @Patch(':id/read') @CanRole(['role_operator', 'role_admin']) read(@Param('id') id: string) { return this.service.snapshot({ read: id }); }
}

@Module({ controllers: [GroupAlertController], providers: [GroupAlertService] })
export class GroupAlertModule {}
