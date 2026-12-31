import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import { LOCAL_SQLITE_CLIENT } from '@server/database/sqlite/tokens';
import { EmailService } from '../email/email.service';
import { OutboundService } from './outbound.service';

@Injectable()
export class OutboundCompletionReminder implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(OutboundCompletionReminder.name);
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    @Inject(LOCAL_SQLITE_CLIENT) private readonly database: Database.Database,
    private readonly outbounds: OutboundService,
    private readonly email: EmailService,
  ) {}

  onModuleInit(): void {
    this.database.prepare("UPDATE outbound_completion_reminder SET status = 'failed', error = '上一轮发送中断，等待重试' WHERE status = 'sending'").run();
    void this.checkDueReminders();
    this.timer = setInterval(() => void this.checkDueReminders(), 60_000);
    this.timer.unref?.();
  }

  onModuleDestroy(): void { if (this.timer) clearInterval(this.timer); }

  async checkDueReminders(now = new Date()): Promise<void> {
    if (this.running) return;
    const local = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now);
    const part = (name: string) => local.find(item => item.type === name)?.value || '';
    const date = `${part('year')}-${part('month')}-${part('day')}`;
    if (Number(part('hour')) < 17) return;
    this.running = true;
    try {
      const pending = this.outbounds.listPendingCompletion(true);
      if (!pending.length) return;
      const grouped = new Map<string, typeof pending>();
      for (const item of pending) {
        const row = this.database.prepare('SELECT created_by FROM outbound_record WHERE id = ?').get(item.recordId) as { created_by?: string } | undefined;
        if (!row?.created_by) continue;
        grouped.set(row.created_by, [...(grouped.get(row.created_by) || []), item]);
      }
      for (const [userId, items] of grouped) {
        const user = this.database.prepare('SELECT email, display_name FROM local_user WHERE id = ? AND enabled = 1').get(userId) as { email?: string; display_name?: string } | undefined;
        if (!user?.email) {
          this.logger.warn(`Skipped outbound completion reminder for user ${userId}: no operator email is configured.`);
          continue;
        }
        const existing = this.database.prepare('SELECT status, updated_at FROM outbound_completion_reminder WHERE user_id = ? AND reminder_date = ?').get(userId, date) as { status: string; updated_at: string } | undefined;
        if (existing?.status === 'sent' || existing?.status === 'sending') continue;
        if (existing?.status === 'failed' && Date.now() - new Date(existing.updated_at).getTime() < 15 * 60_000) continue;
        this.database.prepare(`INSERT INTO outbound_completion_reminder (id, user_id, reminder_date, status) VALUES (?, ?, ?, 'sending')
          ON CONFLICT(user_id, reminder_date) DO UPDATE SET status = 'sending', error = NULL, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')`).run(randomUUID(), userId, date);
        const lines = items.map(item => `- ${item.productName}${item.serialNumber ? `（序列号 ${item.serialNumber}）` : ''}，单号 ${item.orderNo || item.recordId}`).join('\n');
        const result = await this.email.sendEmail({
          to: user.email,
          subject: `库存出库信息待补全提醒（${date}）`,
          content: `${user.display_name || '操作员'}，今天有 ${items.length} 条出库明细仍缺少领用人或领用部门，请登录库存管理系统补全：\n${lines}`,
          isHtml: false,
        });
        this.database.prepare(`UPDATE outbound_completion_reminder SET status = ?, error = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE user_id = ? AND reminder_date = ?`).run(result.success ? 'sent' : 'failed', result.success ? null : result.message, userId, date);
      }
    } catch (error) {
      this.logger.error('Could not send outbound completion reminders.', error instanceof Error ? error.stack : String(error));
    } finally {
      this.running = false;
    }
  }
}
