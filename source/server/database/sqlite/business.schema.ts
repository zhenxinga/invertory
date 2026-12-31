/**
 * SQLite business schema, maintained separately from the retained PostgreSQL
 * reference schema. Dates and structured values are stored as ISO TEXT/JSON.
 */
import { randomUUID } from 'node:crypto';
import { check, index, integer, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { sql } from 'drizzle-orm';
import type { EmailJSConfig, FeishuConfig, NotificationAppState, SMTPConfig } from '../../../shared/api.interface';

const timestamp = (name: string) => text(name).notNull().default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ','now'))`);
const json = <T>(name: string) => text(name, { mode: 'json' }).$type<T>();
const userId = (name: string) => text(name, { mode: 'json' }).$type<string>();

export const product = sqliteTable('product', {
  id: text('id').primaryKey().$defaultFn(randomUUID),
  name: text('name').notNull(),
  code: text('code').notNull(),
  costPrice: real('cost_price').default(0),
  currentStock: integer('current_stock').default(0),
  safetyStock: integer('safety_stock').default(0),
  assetLedger: json<import('../../../shared/api.interface').AssetLedger>('asset_ledger'),
  imageAttachment: json<{ bucket_id: string; file_path: string }>('image_attachment'),
  category: text('category'),
  sellableDays: real('sellable_days'),
  sellableStatus: text('sellable_status'),
  createdAt: timestamp('_created_at'),
  createdBy: userId('_created_by'),
  updatedAt: timestamp('_updated_at'),
  updatedBy: userId('_updated_by'),
}, (t) => [uniqueIndex('idx_product_code_unique').on(t.code), index('idx_product_name').on(t.name), check('product_nonnegative_stock', sql`current_stock >= 0`)]);

export const warehouse = sqliteTable('warehouse', {
  id: text('id').primaryKey().$defaultFn(randomUUID),
  name: text('name').notNull(),
  code: text('code').notNull(),
  address: text('address'),
  manager: text('manager'),
  phone: text('phone'),
  remark: text('remark'),
  isDefault: integer('is_default', { mode: 'boolean' }).default(false),
  createdAt: timestamp('_created_at'),
  createdBy: userId('_created_by'),
  updatedAt: timestamp('_updated_at'),
  updatedBy: userId('_updated_by'),
}, (t) => [uniqueIndex('idx_warehouse_code_unique').on(t.code), index('idx_warehouse_name').on(t.name)]);

export const inboundRecord = sqliteTable('inbound_record', {
  id: text('id').primaryKey().$defaultFn(randomUUID),
  productId: text('product_id').notNull(),
  quantity: integer('quantity').notNull().default(0),
  operator: text('operator').notNull(),
  attachments: json<Array<{ bucket_id: string; file_path: string }>>('attachments'),
  warehouse: text('warehouse'),
  remark: text('remark'),
  orderNo: text('order_no'),
  items: json<import('../../../shared/api.interface').InboundItem[]>('items').default([]),
  inType: text('in_type').default('tear_order'),
  idempotencyKey: text('idempotency_key'), requestHash: text('request_hash'),
  createdAt: timestamp('_created_at'),
  createdBy: userId('_created_by'),
  updatedAt: timestamp('_updated_at'),
  updatedBy: userId('_updated_by'),
}, (t) => [index('idx_inbound_product_id').on(t.productId), index('idx_inbound_order_no').on(t.orderNo), index('idx_inbound_in_type').on(t.inType)]);

export const outboundRecord = sqliteTable('outbound_record', {
  id: text('id').primaryKey().$defaultFn(randomUUID),
  productId: text('product_id').notNull(),
  quantity: integer('quantity').notNull().default(0),
  operator: text('operator').notNull(),
  attachments: json<Array<{ bucket_id: string; file_path: string }>>('attachments'),
  warehouse: text('warehouse'),
  remark: text('remark'),
  orderNo: text('order_no'),
  items: json<import('../../../shared/api.interface').OutboundItem[]>('items').default([]),
  outboundType: text('outbound_type').default('requisition'),
  outType: text('out_type').default('requisition'),
  sourceWarehouse: text('source_warehouse'),
  idempotencyKey: text('idempotency_key'), requestHash: text('request_hash'),
  createdAt: timestamp('_created_at'),
  createdBy: userId('_created_by'),
  updatedAt: timestamp('_updated_at'),
  updatedBy: userId('_updated_by'),
}, (t) => [index('idx_outbound_product_id').on(t.productId), index('idx_outbound_order_no').on(t.orderNo), index('idx_outbound_out_type').on(t.outType), index('idx_outbound_source_warehouse').on(t.sourceWarehouse), index('idx_outbound_type').on(t.outboundType)]);

export const orderNumber = sqliteTable('order_number', {
  id: text('id').primaryKey().$defaultFn(randomUUID), orderNo: text('order_no').notNull(), orderType: text('order_type').notNull(), referenceId: text('reference_id'),
  createdAt: text('created_at').default(sql`CURRENT_TIMESTAMP`), createdBy: text('_created_by'), updatedAt: timestamp('_updated_at'), updatedBy: text('_updated_by'),
}, (t) => [uniqueIndex('idx_order_number_no_unique').on(t.orderNo), index('idx_order_number_type').on(t.orderType)]);

export const alertRecord = sqliteTable('alert_record', {
  id: text('id').primaryKey().$defaultFn(randomUUID), productId: text('product_id').notNull().references(() => product.id), productName: text('product_name').notNull(),
  alertType: text('alert_type').notNull(), currentStock: integer('current_stock').default(0), safetyStock: integer('safety_stock').default(0), shortAmount: integer('short_amount').default(0),
  isRead: integer('is_read', { mode: 'boolean' }).default(false), isHandled: integer('is_handled', { mode: 'boolean' }).default(false), handledAt: text('handled_at'),
  sellableDays: real('sellable_days'), sellableStatus: text('sellable_status'), createdAt: timestamp('_created_at'), createdBy: text('_created_by'), updatedAt: timestamp('_updated_at'), updatedBy: text('_updated_by'),
}, (t) => [index('idx_alert_is_read').on(t.isRead), index('idx_alert_product_id').on(t.productId), index('idx_alert_type').on(t.alertType), check('alert_record_alert_type_check', sql`${t.alertType} IN ('out_of_stock','low_stock','outbound_error','data_error','emergency','overstock')`)]);

export const emailConfig = sqliteTable('email_config', {
  id: text('id').primaryKey().$defaultFn(randomUUID), smtpHost: text('smtp_host').notNull(), smtpPort: integer('smtp_port').notNull().default(587), smtpUser: text('smtp_user').notNull(), smtpPass: text('smtp_pass').notNull(),
  fromName: text('from_name'), fromEmail: text('from_email'), isSsl: integer('is_ssl', { mode: 'boolean' }).default(true), isEnabled: integer('is_enabled', { mode: 'boolean' }).default(true),
  toEmails: json<string[]>('to_emails').default(['']), reminderInterval: integer('reminder_interval').default(60), reminderTypes: json<string[]>('reminder_types').default(['inventory_alert','issue_alert']),
  dailyDigestTime: text('daily_digest_time').default('09:00'), dailyDigestEnabled: integer('daily_digest_enabled', { mode: 'boolean' }).default(false),
  createdAt: timestamp('_created_at'), createdBy: text('_created_by'), updatedAt: timestamp('_updated_at'), updatedBy: text('_updated_by'),
});

export const dailyInventoryStats = sqliteTable('daily_inventory_stats', {
  id: text('id').primaryKey().$defaultFn(randomUUID), statDate: text('stat_date').notNull(), totalStockValue: real('total_stock_value').default(0),
  totalInboundQuantity: integer('total_inbound_quantity').default(0), totalOutboundQuantity: integer('total_outbound_quantity').default(0), alertCount: integer('alert_count').default(0),
  createdAt: timestamp('_created_at'), createdBy: text('_created_by'), updatedAt: timestamp('_updated_at'), updatedBy: text('_updated_by'),
}, (t) => [index('idx_daily_stats_date').on(t.statDate)]);

export const issueFieldConfig = sqliteTable('issue_field_config', {
  id: text('id').primaryKey().$defaultFn(randomUUID), name: text('name').notNull(), fieldKey: text('field_key').notNull(), fieldType: text('field_type').notNull().default('text'),
  isRequired: integer('is_required', { mode: 'boolean' }).default(false), isEnabled: integer('is_enabled', { mode: 'boolean' }).default(true), sortOrder: integer('sort_order').default(0),
  options: json<Array<{ label: string; value: string }>>('options'), createdAt: timestamp('_created_at'), createdBy: text('_created_by'), updatedAt: timestamp('_updated_at'), updatedBy: text('_updated_by'),
}, (t) => [index('idx_issue_field_config_enabled').on(t.isEnabled), index('idx_issue_field_config_sort').on(t.sortOrder)]);

export const issueTypeConfig = sqliteTable('issue_type_config', {
  id: text('id').primaryKey().$defaultFn(randomUUID), name: text('name').notNull(), code: text('code').notNull(), description: text('description'),
  isEnabled: integer('is_enabled', { mode: 'boolean' }).default(true), sortOrder: integer('sort_order').default(0),
  createdAt: timestamp('_created_at'), createdBy: text('_created_by'), updatedAt: timestamp('_updated_at'), updatedBy: text('_updated_by'),
}, (t) => [index('idx_issue_type_config_enabled').on(t.isEnabled), index('idx_issue_type_config_sort').on(t.sortOrder)]);

export const issueRecord = sqliteTable('issue_record', {
  id: text('id').primaryKey().$defaultFn(randomUUID), issueTypeId: text('issue_type_id').notNull().references(() => issueTypeConfig.id), trackingNo: text('tracking_no'), orderNo: text('order_no'),
  productName: text('product_name'), description: text('description'), status: text('status').default('pending'), priority: text('priority').default('medium'),
  customFields: json<Record<string, unknown>>('custom_fields').notNull().default({}), attachments: json<Array<{ bucket_id: string; file_path: string }>>('attachments'),
  handler: text('handler'), resolvedAt: text('resolved_at'), resolutionNote: text('resolution_note'), warehouse: text('warehouse'),
  createdAt: timestamp('_created_at'), createdBy: text('_created_by'), updatedAt: timestamp('_updated_at'), updatedBy: text('_updated_by'),
}, (t) => [index('idx_issue_record_order').on(t.orderNo), index('idx_issue_record_status').on(t.status), index('idx_issue_record_tracking').on(t.trackingNo), index('idx_issue_record_type').on(t.issueTypeId)]);

export const notificationSettings = sqliteTable('notification_settings', {
  id: text('id').primaryKey().$defaultFn(randomUUID), userId: text('user_id'), notificationEnabled: integer('notification_enabled', { mode: 'boolean' }).default(false), autoEmailEnabled: integer('auto_email_enabled', { mode: 'boolean' }).default(false),
  emailProvider: text('email_provider').default('smtp'), emailjsConfig: json<EmailJSConfig>('emailjs_config'), smtpConfig: json<SMTPConfig>('smtp_config'), feishuConfig: json<FeishuConfig>('feishu_config'), appState: json<NotificationAppState>('app_state'),
  createdAt: timestamp('_created_at'), createdBy: text('_created_by'), updatedAt: timestamp('_updated_at'), updatedBy: text('_updated_by'),
}, (t) => [index('idx_notification_settings_user_id').on(t.userId)]);

export const automationConfig = sqliteTable('automation_config', {
  id: text('id').primaryKey().$defaultFn(randomUUID), configKey: text('config_key').notNull(), configValue: json<Record<string, unknown>>('config_value').notNull().default({}),
  createdAt: timestamp('_created_at'), createdBy: text('_created_by'), updatedAt: timestamp('_updated_at'), updatedBy: text('_updated_by'),
}, (t) => [index('idx_automation_config_key').on(t.configKey)]);

export const localUser = sqliteTable('local_user', {
  id: text('id').primaryKey(),
  account: text('account').notNull(),
  displayName: text('display_name').notNull(),
  email: text('email'),
  passwordSalt: text('password_salt').notNull(),
  passwordHash: text('password_hash').notNull(),
  role: text('role', { enum: ['role_admin', 'role_operator'] }).notNull(),
  enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
  authVersion: integer('auth_version').notNull().default(1),
  createdAt: timestamp('created_at'),
  updatedAt: timestamp('updated_at'),
}, (t) => [uniqueIndex('idx_local_user_account_nocase').on(t.account), index('idx_local_user_enabled_role').on(t.enabled, t.role)]);

export const systemConfig = sqliteTable('system_config', {
  id: text('id').primaryKey().$defaultFn(randomUUID), configKey: text('config_key').notNull(), configValue: text('config_value').notNull(), description: text('description'),
  createdAt: timestamp('_created_at'), createdBy: text('_created_by'), updatedAt: timestamp('_updated_at'), updatedBy: text('_updated_by'),
}, (t) => [index('idx_system_config_key').on(t.configKey)]);

export const tosConfig = sqliteTable('tos_config', {
  id: text('id').primaryKey().$defaultFn(randomUUID), userId: text('user_id'), enabled: integer('enabled', { mode: 'boolean' }).default(false), endpoint: text('endpoint'), region: text('region').default('cn-beijing'),
  bucketName: text('bucket_name'), customDomain: text('custom_domain'), accessKeyId: text('access_key_id'), accessKeySecret: text('access_key_secret'),
  createdAt: timestamp('_created_at'), createdBy: text('_created_by'), updatedAt: timestamp('_updated_at'), updatedBy: text('_updated_by'),
}, (t) => [index('idx_tos_config_user_id').on(t.userId)]);

export const stocktakeOrder = sqliteTable('stocktake_order', {
  id: text('id').primaryKey().$defaultFn(randomUUID), orderNo: text('order_no').notNull(), warehouse: text('warehouse'), status: text('status').notNull().default('draft'), remark: text('remark'),
  createdBy: text('_created_by'), operatorId: text('operator_id'), reviewerId: text('reviewer_id'), reviewedBy: text('reviewed_by'), reviewedAt: text('reviewed_at'), submittedAt: text('submitted_at'), approvedAt: text('approved_at'),
  createdAt: timestamp('_created_at'), updatedAt: timestamp('_updated_at'),
}, (t) => [index('idx_stocktake_order_status').on(t.status)]);

export const stocktakeItem = sqliteTable('stocktake_item', {
  id: text('id').primaryKey().$defaultFn(randomUUID), stocktakeId: text('stocktake_id').notNull().references(() => stocktakeOrder.id), productId: text('product_id').notNull().references(() => product.id),
  productName: text('product_name'), productCode: text('product_code'), bookQuantity: integer('book_quantity').notNull(), actualQuantity: integer('actual_quantity'), differenceQuantity: integer('difference_quantity'), reason: text('reason'),
  createdAt: timestamp('_created_at'), updatedAt: timestamp('_updated_at'),
}, (t) => [index('idx_stocktake_item_product_order').on(t.productId, t.stocktakeId)]);

export const stockAdjustment = sqliteTable('stock_adjustment', {
  id: text('id').primaryKey().$defaultFn(randomUUID), stocktakeId: text('stocktake_id').notNull().references(() => stocktakeOrder.id), productId: text('product_id').notNull().references(() => product.id),
  warehouse: text('warehouse'), beforeQuantity: integer('before_quantity').notNull(), adjustmentQuantity: integer('adjustment_quantity').notNull(), afterQuantity: integer('after_quantity').notNull(), reason: text('reason'), createdBy: text('_created_by'), createdAt: timestamp('_created_at'),
}, (t) => [index('idx_stock_adjustment_order_product').on(t.stocktakeId, t.productId)]);
