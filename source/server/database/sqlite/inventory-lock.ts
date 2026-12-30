import { ConflictException } from '@nestjs/common';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { and, eq, inArray } from 'drizzle-orm';
import * as sqliteSchema from './business.schema';
import { stocktakeItem, stocktakeOrder } from './business.schema';

export type InventoryTransaction = Parameters<Parameters<BetterSQLite3Database<typeof sqliteSchema>['transaction']>[0]>[0];

const LOCKING_STOCKTAKE_STATUSES = ['counting', 'pending_confirm', 'pending_review'];

/** Prevent stock-changing writes until every active stocktake for the product is closed. */
export function assertProductsNotLockedByStocktake(tx: InventoryTransaction, productIds: string[]): void {
  const ids = [...new Set(productIds.filter(Boolean))];
  if (!ids.length) return;

  const [locked] = tx.select({ productId: stocktakeItem.productId, orderNo: stocktakeOrder.orderNo })
    .from(stocktakeItem)
    .innerJoin(stocktakeOrder, eq(stocktakeItem.stocktakeId, stocktakeOrder.id))
    .where(and(inArray(stocktakeItem.productId, ids), inArray(stocktakeOrder.status, LOCKING_STOCKTAKE_STATUSES)))
    .limit(1)
    .all();
  if (locked) throw new ConflictException(`商品正在未完成的盘点单 ${locked.orderNo} 中，盘点完成或取消前不能变更库存及相关单据`);
}
