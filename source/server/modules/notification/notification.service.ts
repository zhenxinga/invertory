import { Injectable, Inject, Logger } from '@nestjs/common';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import * as sqliteSchema from '@server/database/sqlite/business.schema';
import { notificationSettings } from '@server/database/sqlite/business.schema';
import { LOCAL_DRIZZLE_DATABASE } from '@server/database/sqlite/tokens';
import { eq } from 'drizzle-orm';
import type {
  NotificationSettings,
  UpdateNotificationSettingsRequest,
  MigrateLocalStorageRequest,
} from '@shared/api.interface';

@Injectable()
export class NotificationService {
  private readonly logger = new Logger(NotificationService.name);

  constructor(
    @Inject(LOCAL_DRIZZLE_DATABASE) private readonly db: BetterSQLite3Database<typeof sqliteSchema>,
  ) {}

  private toResponse(settings: typeof notificationSettings.$inferSelect): NotificationSettings {
    return {
      id: settings.id,
      notificationEnabled: settings.notificationEnabled ?? false,
      autoEmailEnabled: settings.autoEmailEnabled ?? false,
      emailProvider: (settings.emailProvider ?? 'smtp') as NotificationSettings['emailProvider'],
      emailjsConfig: settings.emailjsConfig as NotificationSettings['emailjsConfig'],
      smtpConfig: settings.smtpConfig as NotificationSettings['smtpConfig'],
      feishuConfig: settings.feishuConfig as NotificationSettings['feishuConfig'],
      appState: settings.appState as NotificationSettings['appState'],
      createdAt: settings.createdAt,
      updatedAt: settings.updatedAt,
    };
  }

  async getSettings(userId: string): Promise<NotificationSettings | null> {
    try {
      const [settings] = await this.db
        .select()
        .from(notificationSettings)
        .where(eq(notificationSettings.userId, userId));

      if (!settings) {
        return null;
      }

      return this.toResponse(settings);
    } catch (error) {
      this.logger.error('获取通知设置失败', error);
      throw error;
    }
  }

  async updateSettings(
    userId: string,
    data: UpdateNotificationSettingsRequest,
  ): Promise<NotificationSettings> {
    try {
      // 检查是否已有设置
      const [existing] = await this.db
        .select()
        .from(notificationSettings)
        .where(eq(notificationSettings.userId, userId));

      if (existing) {
        // 更新现有设置
        const [updated] = await this.db
          .update(notificationSettings)
          .set({
            ...(data.notificationEnabled !== undefined && { notificationEnabled: data.notificationEnabled }),
            ...(data.autoEmailEnabled !== undefined && { autoEmailEnabled: data.autoEmailEnabled }),
            ...(data.emailProvider && { emailProvider: data.emailProvider }),
            ...(data.emailjsConfig && { emailjsConfig: data.emailjsConfig }),
            ...(data.smtpConfig && { smtpConfig: data.smtpConfig }),
            ...(data.feishuConfig && { feishuConfig: data.feishuConfig }),
            ...(data.appState && { appState: data.appState }),
          })
          .where(eq(notificationSettings.userId, userId))
          .returning();

        if (!updated) throw new Error(`Notification settings update returned no row for user ${userId}`);
        return this.toResponse(updated);
      } else {
        // 创建新设置
        const [created] = await this.db
          .insert(notificationSettings)
          .values({
            userId,
            notificationEnabled: data.notificationEnabled ?? false,
            autoEmailEnabled: data.autoEmailEnabled ?? false,
            emailProvider: data.emailProvider ?? 'smtp',
            emailjsConfig: data.emailjsConfig,
            smtpConfig: data.smtpConfig,
            feishuConfig: data.feishuConfig,
            appState: data.appState,
          })
          .returning();

        if (!created) throw new Error(`Notification settings insert returned no row for user ${userId}`);
        return this.toResponse(created);
      }
    } catch (error) {
      this.logger.error('更新通知设置失败', error);
      throw error;
    }
  }

  async migrateLocalStorage(
    userId: string,
    data: MigrateLocalStorageRequest,
  ): Promise<void> {
    try {
      // 检查是否已有设置
      const [existing] = await this.db
        .select()
        .from(notificationSettings)
        .where(eq(notificationSettings.userId, userId));

      if (!existing) {
        // 只有当没有设置时才创建
        await this.db
          .insert(notificationSettings)
          .values({
            userId,
            notificationEnabled: data.notificationEnabled ?? false,
            autoEmailEnabled: data.autoEmailEnabled ?? false,
            emailProvider: data.emailProvider ?? 'smtp',
            emailjsConfig: data.emailjsConfig,
            smtpConfig: data.smtpConfig,
            feishuConfig: data.feishuConfig,
            appState: data.appState,
          });
      }
    } catch (error) {
      this.logger.error('迁移本地存储失败', error);
      throw error;
    }
  }
}
