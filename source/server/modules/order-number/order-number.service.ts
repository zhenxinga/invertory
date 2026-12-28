import { Injectable, Inject, Logger } from '@nestjs/common';
import { DRIZZLE_DATABASE, type PostgresJsDatabase } from '@lark-apaas/fullstack-nestjs-core';
import { orderNumber } from '@server/database/schema';
import { sql } from 'drizzle-orm';

@Injectable()
export class OrderNumberService {
  private readonly logger = new Logger(OrderNumberService.name);

  constructor(
    @Inject(DRIZZLE_DATABASE) private readonly db: PostgresJsDatabase,
  ) {}

  /**
   * 生成新的订单编号
   * 格式: YYYYMMDD + 2位序号 (01-99)
   * 示例: 2026021401, 2026021402, ...
   * 每天从01开始，最大99
   * 出库和入库共享同一个订单号序列
   *
   * 并发安全：使用事务 + PG 顾问锁 (pg_advisory_xact_lock) 串行化同日
   * 订单号生成，避免并发下产生重复序号。锁 key 为日期的 hash 值，
   * 因此不同日期互不影响。
   */
  async generateOrderNumber(orderType: 'inbound' | 'outbound', referenceId: string): Promise<string> {
    try {
      const today = new Date();
      const dateStr = today.toISOString().slice(0, 10).replace(/-/g, ''); // YYYYMMDD

      const result = await this.db.transaction(async (tx) => {
        // 顾问锁：同日订单号生成串行化，不同日期互不阻塞
        // 使用 dateStr 的 hash 值作为锁 key（int8 范围内）
        await tx.execute(
          sql`SELECT pg_advisory_xact_lock(hashtext(${dateStr}))`,
        );

        // 在锁内查询今日最大序号
        const todayRecords = await tx
          .select({ orderNo: orderNumber.orderNo })
          .from(orderNumber)
          .where(
            sql`CAST(${orderNumber.orderNo} AS TEXT) LIKE ${dateStr + '%'}`,
          )
          .orderBy(
            sql`CAST(SUBSTRING(CAST(${orderNumber.orderNo} AS TEXT) FROM 9) AS INTEGER) DESC`,
          );

        let nextSeq = 1;
        if (todayRecords.length > 0) {
          const maxRecord = todayRecords[0];
          const suffixLength = Math.max(2, maxRecord.orderNo.length - 8);
          const currentSeq = parseInt(maxRecord.orderNo.slice(-suffixLength), 10);
          if (!isNaN(currentSeq)) {
            nextSeq = currentSeq + 1;
          }
        }

        if (nextSeq > 100000000) {
          throw new Error('今日订单号已用完，最大99');
        }

        const orderNo = `${dateStr}${String(nextSeq).padStart(9, '0')}`;

        // 在同一事务内插入订单号记录
        await tx.insert(orderNumber).values({
          orderNo,
          orderType,
          referenceId,
        });

        return orderNo;
      });

      this.logger.log(`生成订单号: ${result}, 类型: ${orderType}`);
      return result;
    } catch (error) {
      this.logger.error('生成订单号失败', error);
      throw error;
    }
  }

  /**
   * 获取下一个订单号（预览用，不实际生成）
   * 出库和入库共享同一个订单号序列
   */
  async peekNextOrderNumber(orderType: 'inbound' | 'outbound'): Promise<string> {
    try {
      const today = new Date();
      const dateStr = today.toISOString().slice(0, 10).replace(/-/g, ''); // YYYYMMDD

      const [maxRecord] = await this.db
        .select({ orderNo: orderNumber.orderNo })
        .from(orderNumber)
        .where(
          sql`CAST(${orderNumber.orderNo} AS TEXT) LIKE ${dateStr + '%'}`,
        )
        .orderBy(
          sql`CAST(SUBSTRING(CAST(${orderNumber.orderNo} AS TEXT) FROM 9) AS INTEGER) DESC`,
        )
        .limit(1);

      let nextSeq = 1;
      if (maxRecord?.orderNo) {
        const suffixLength = Math.max(2, maxRecord.orderNo.length - 8);
        const currentSeq = parseInt(maxRecord.orderNo.slice(-suffixLength), 10);
        if (!isNaN(currentSeq)) {
          nextSeq = currentSeq + 1;
        }
      }

      if (nextSeq > 100000000) {
        return '已用完';
      }

      return `${dateStr}${String(nextSeq).padStart(9, '0')}`;
    } catch (error) {
      this.logger.error('获取下一个订单号失败', error);
      throw error;
    }
  }
}
