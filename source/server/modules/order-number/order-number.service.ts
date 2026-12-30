import { Inject, Injectable, Logger } from '@nestjs/common';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { like } from 'drizzle-orm';
import * as sqliteSchema from '@server/database/sqlite/business.schema';
import { orderNumber } from '@server/database/sqlite/business.schema';
import { LOCAL_DRIZZLE_DATABASE } from '@server/database/sqlite/tokens';

@Injectable()
export class OrderNumberService {
  private readonly logger = new Logger(OrderNumberService.name);

  constructor(
    @Inject(LOCAL_DRIZZLE_DATABASE) private readonly db: BetterSQLite3Database<typeof sqliteSchema>,
  ) {}

  /** Allocate a shared per-day inbound/outbound sequence under SQLite's write lock. */
  async generateOrderNumber(orderType: 'inbound' | 'outbound', referenceId: string): Promise<string> {
    try {
      const orderNo = this.db.transaction((tx) => this.generateOrderNumberInTransaction(tx, orderType, referenceId), { behavior: 'immediate' });

      this.logger.log(`生成订单号: ${orderNo}, 类型: ${orderType}`);
      return orderNo;
    } catch (error) {
      this.logger.error('生成订单号失败', error);
      throw error;
    }
  }

  /** Reserve an order number inside a caller's business transaction. */
  generateOrderNumberInTransaction(
    tx: Parameters<Parameters<BetterSQLite3Database<typeof sqliteSchema>['transaction']>[0]>[0],
    orderType: 'inbound' | 'outbound',
    referenceId: string,
  ): string {
    const datePrefix = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const rows = tx.select({ orderNo: orderNumber.orderNo })
      .from(orderNumber)
      .where(like(orderNumber.orderNo, `${datePrefix}%`))
      .all();
    const maxSequence = rows.reduce((max, row) => {
      const suffix = Number.parseInt(row.orderNo.slice(8), 10);
      return Number.isSafeInteger(suffix) ? Math.max(max, suffix) : max;
    }, 0);
    const nextSequence = maxSequence + 1;
    if (nextSequence > 999_999_999) throw new Error('今日订单号已用完');
    const nextOrderNo = `${datePrefix}${String(nextSequence).padStart(9, '0')}`;
    tx.insert(orderNumber).values({ orderNo: nextOrderNo, orderType, referenceId }).run();
    return nextOrderNo;
  }

  /** Preview the next shared daily sequence without reserving it. */
  async peekNextOrderNumber(_orderType: 'inbound' | 'outbound'): Promise<string> {
    try {
      const datePrefix = new Date().toISOString().slice(0, 10).replace(/-/g, '');
      const rows = this.db.select({ orderNo: orderNumber.orderNo })
        .from(orderNumber)
        .where(like(orderNumber.orderNo, `${datePrefix}%`))
        .all();
      const maxSequence = rows.reduce((max, row) => {
        const suffix = Number.parseInt(row.orderNo.slice(8), 10);
        return Number.isSafeInteger(suffix) ? Math.max(max, suffix) : max;
      }, 0);
      const nextSequence = maxSequence + 1;
      return nextSequence > 999_999_999 ? '已用完' : `${datePrefix}${String(nextSequence).padStart(9, '0')}`;
    } catch (error) {
      this.logger.error('获取下一个订单号失败', error);
      throw error;
    }
  }
}
