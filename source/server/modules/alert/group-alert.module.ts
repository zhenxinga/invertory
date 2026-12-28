import { Module, Injectable, Inject, Controller, Get, Put, Patch, Body, Param, BadRequestException, OnModuleInit, OnModuleDestroy } from '@nestjs/common';
import { DRIZZLE_DATABASE, NeedLogin, CanRole, type PostgresJsDatabase } from '@lark-apaas/fullstack-nestjs-core';
import { sql } from 'drizzle-orm';
import { product, stocktakeItem, stocktakeOrder } from '@server/database/schema';
import { randomUUID } from 'crypto';

@Injectable()
export class GroupAlertService implements OnModuleInit, OnModuleDestroy {
  private timer: ReturnType<typeof setInterval>;
  constructor(@Inject(DRIZZLE_DATABASE) private db: PostgresJsDatabase) {}
  async onModuleInit() {
    await this.db.execute(sql`CREATE TABLE IF NOT EXISTS inventory_group_alert_state (id integer PRIMARY KEY, data jsonb NOT NULL)`);
    await this.db.execute(sql`INSERT INTO inventory_group_alert_state VALUES (1, '{"rules":{},"events":[]}') ON CONFLICT DO NOTHING`);
    this.timer = setInterval(() => { this.snapshot().catch(console.error); }, 15000);
  }
  onModuleDestroy() { clearInterval(this.timer); }
  async snapshot(change?: { key?: string; rule?: any; read?: string }) {
    return this.db.transaction(async tx => {
      const records = await tx.execute(sql`SELECT data FROM inventory_group_alert_state WHERE id=1 FOR UPDATE`);
      const state = records[0].data as any;
      if (change?.rule) state.rules[change.key!] = change.rule;
      if (change?.read) { const event = state.events.find((e: any) => e.id === change.read); if (event) event.isRead = true; }
      const products = await tx.select().from(product);
      const counts = await tx.execute(sql`SELECT i.product_id, max(o.reviewed_at) AS counted_at FROM ${stocktakeItem} i JOIN ${stocktakeOrder} o ON o.id=i.stocktake_id WHERE o.status='completed' AND i.actual_quantity IS NOT NULL GROUP BY i.product_id`);
      const counted = new Map(Array.from(counts).map((x: any) => [x.product_id, x.counted_at]));
      const groups = new Map<string, any>();
      for (const p of products) {
        const ledger = (p.assetLedger || {}) as Record<string, string>;
        const dims = [
          ledger['库房区域']?.trim() || ledger['在库区域']?.trim() || '',
          ledger['资产类别']?.trim() || ledger['资产类型']?.trim() || p.category || '',
          ledger['资产型号']?.trim() || p.name || '',
          ledger['单位']?.trim() || ledger['计量单位']?.trim() || '',
        ];
        const key = JSON.stringify(dims);
        const g = groups.get(key) || { key, warehouse: dims[0], category: dims[1], model: dims[2], unit: dims[3], quantity: 0, items: [] };
        g.quantity += Number(p.currentStock ?? 0);
        g.items.push({ id: p.id, code: p.code, name: p.name, quantity: Number(p.currentStock ?? 0), countedAt: counted.get(p.id) || null });
        groups.set(key, g);
      }
      for (const [key, rule] of Object.entries(state.rules) as any) {
        if (!groups.has(key)) groups.set(key, { key, warehouse: rule.warehouse, category: rule.category, model: rule.model, unit: rule.unit, quantity: 0, items: [] });
      }
      const now = new Date().toISOString();
      for (const g of groups.values()) {
        const r = state.rules[g.key]; g.rule = r || null;
        g.status = !r?.enabled ? 'normal' : g.quantity === 0 && r.zeroAlert ? 'out_of_stock' : g.quantity < r.lower ? 'low_stock' : r.upper !== null && g.quantity > r.upper ? 'overstock' : 'normal';
        g.amount = g.status === 'overstock' ? g.quantity - r.upper : r ? Math.max(0, r.lower - g.quantity) : 0;
        g.overdueCount = r?.enabled && r.countDays ? g.items.filter((i: any) => !i.countedAt || Date.now() - new Date(i.countedAt).getTime() > r.countDays * 86400000).length : 0;
        for (const kind of ['inventory', 'stocktake']) {
          const active = kind === 'inventory' ? g.status !== 'normal' : g.overdueCount > 0;
          const type = kind === 'inventory' ? g.status : 'overdue';
          let event = state.events.find((e: any) => e.key === g.key && e.kind === kind && !e.resolvedAt);
          if (active) {
            if (!event) { event = { id: randomUUID(), key: g.key, kind, createdAt: now, isRead: false }; state.events.push(event); }
            if (event.type && event.type !== type) event.isRead = false;
            Object.assign(event, { warehouse: g.warehouse, category: g.category, model: g.model, type, quantity: g.quantity, amount: g.amount, overdueCount: g.overdueCount, owner: r.owner, lower: r.lower, upper: r.upper, unit: g.unit, updatedAt: now });
          } else if (event) { event.resolvedAt = now; }
        }
      }
      for (const e of state.events) if (!groups.has(e.key) && !e.resolvedAt) e.resolvedAt = now;
      await tx.execute(sql`UPDATE inventory_group_alert_state SET data=${JSON.stringify(state)}::jsonb WHERE id=1`);
      return { groups: Array.from(groups.values()), events: state.events.slice().reverse() };
    });
  }
  save(body: any) {
    if (!body || !['warehouse','category','model','unit','owner'].every(k => typeof body[k] === 'string') || !body.warehouse.trim() || !body.category.trim() || !body.model.trim() || typeof body.enabled !== 'boolean' || typeof body.zeroAlert !== 'boolean' || !Number.isInteger(body.lower) || body.lower < 0 || (body.upper !== null && (!Number.isInteger(body.upper) || body.upper < body.lower)) || (body.countDays !== null && (!Number.isInteger(body.countDays) || body.countDays <= 0))) throw new BadRequestException('请填写仓库、类别、型号及有效阈值，上限不得低于下限');
    const rule = Object.fromEntries(['warehouse','category','model','unit','owner','enabled','zeroAlert','lower','upper','countDays'].map(k => [k, typeof body[k] === 'string' ? body[k].trim() : body[k]]));
    return this.snapshot({ key: JSON.stringify([rule.warehouse,rule.category,rule.model,rule.unit]), rule });
  }
}
@Controller('api/group-alerts')
@NeedLogin()
class GroupAlertController {
  constructor(private service: GroupAlertService) {}
  @Get() list() { return this.service.snapshot(); }
  @Put('rules') @CanRole(['role_admin']) save(@Body() body: any) { return this.service.save(body); }
  @Patch(':id/read') read(@Param('id') id: string) { return this.service.snapshot({ read: id }); }
}
@Module({ controllers: [GroupAlertController], providers: [GroupAlertService] })
export class GroupAlertModule {}
