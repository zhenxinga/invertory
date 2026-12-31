/* 前后端共享的类型定义 */

// ==================== 基础类型 ====================

/** 文件附件信息 */
export interface FileAttachment {
  bucket_id: string;
  file_path: string;
  download_url?: string;
}

/** 分页请求参数 */
export interface PaginationParams {
  page?: number;
  pageSize?: number;
}

/** 分页响应结构 */
export interface PaginatedResponse<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

// ==================== 货品管理 ====================

/** 旧库存数量状态（预警规则兼容） */
export type ProductStatus = 'emergency' | 'safe' | 'normal' | 'overstock';

/** 旧预警状态类型，暂供库存数量规则内部使用 */
export type SellableStatus = 'emergency' | 'safe' | 'normal' | 'overstock';

/** 货品基础信息 */
export const inventoryColumns = ["库房区域", "在库区域", "数量", "资产类型", "资产类别", "资产型号", "资产编号", "序列号", "出库类型", "入库日期", "出库日期", "归还日期", "设备状态", "归还/领用人员部门", "归还/领用人员姓名", "设备分类", "备注"] as const;
export type AssetLedger = Partial<Record<typeof inventoryColumns[number], string>> & Record<string, string | undefined>;

export interface Product {
  assetLedger?: AssetLedger | null;
  id: string;
  name: string;
  code: string;
  currentStock: number;
  safetyStock: number;
  imageAttachment: FileAttachment | null;
  category: string | null;
  createdAt: string;
  updatedAt: string;
}

/** 创建货品请求 */
export interface CreateProductRequest {
  assetLedger?: AssetLedger | null;
  name: string;
  code: string;
  currentStock?: number;
  safetyStock: number;
  imageAttachment?: FileAttachment | null;
  category?: string | null;
}

/** 更新货品请求 */
export interface UpdateProductRequest {
  assetLedger?: AssetLedger | null;
  name?: string;
  code?: string;
  currentStock?: number;
  safetyStock?: number;
  imageAttachment?: FileAttachment | null;
  category?: string | null;
}

/** 货品列表响应 */
export type ProductListResponse = PaginatedResponse<Product>;

/** 货品列表查询参数 */
export interface ProductListParams extends PaginationParams {
  keyword?: string;
  status?: ProductStatus | 'lowStock' | 'shipped' | 'received' | 'transferred';
  warehouse?: string;
  sortField?: 'currentStock';
  sortOrder?: 'asc' | 'desc';
}

/** 货品各仓库库存信息 */
export interface ProductWarehouseStock {
  warehouseId: string;
  warehouseName: string;
  inboundQuantity: number;
  outboundQuantity: number;
  currentStock: number;
}

/** 货品仓库库存响应 */
export interface ProductWarehouseStockResponse {
  productId: string;
  productName: string;
  productCode?: string;
  totalStock: number;
  warehouses: ProductWarehouseStock[];
}

/** 系统配置项 */
export interface SystemConfig {
  id: string;
  configKey: string;
  configValue: string;
  description: string | null;
  createdAt: string;
  updatedAt: string;
}

/** 旧库存数量预警阈值配置（保留原字段名以兼容现有配置） */
export interface SellableDaysThresholdConfig {
  emergencyDays: number;
  safeDays: number;
  overstockDays: number;
}

/** 更新预警阈值配置请求 */
export interface UpdateThresholdConfigRequest {
  emergencyDays?: number;
  safeDays?: number;
  overstockDays?: number;
}

// ==================== 入库管理 ====================

/** 入库类型 */
export type InboundType = 'tear_order' | 'inventory_check' | 'purchase' | 'return';

/** 入库类型显示名称映射 */
export const InboundTypeMap: Record<InboundType, string> = {
  tear_order: '撕单入库',
  inventory_check: '盘点入库',
  purchase: '采购入库',
  return: '归还入库',
};

/** 入库货品项 */
export interface InboundItem {
  productId: string;
  productName?: string;
  quantity: number;
  /** 导入表中的完整资产台账字段 */
  assetData?: Record<string, string | number | null>;
  returnerName?: string;
  returnerDepartment?: string;
  originalHolderName?: string;
  originalHolderDepartment?: string;
  sourceOutboundOrderNo?: string;
}

/** 入库记录 - 订单级聚合 */
export interface InboundRecord {
  id: string;
  productId: string;
  productName?: string;
  quantity: number;
  operator: string;
  warehouse?: string;
  remark?: string;
  orderNo?: string;
  inType: InboundType;
  attachments: FileAttachment[];
  attachmentCount: number;
  items: InboundItem[];
  itemCount: number;
  totalQuantity: number;
  createdAt: string;
}

/** 创建入库记录请求 */
export interface CreateInboundRequest {
  /** Reuse the same key when retrying one create operation. */
  idempotencyKey?: string;
  items: InboundItem[];
  operator: string;
  warehouse?: string;
  remark?: string;
  inType?: InboundType;
  attachments?: FileAttachment[];
}

/** 更新入库记录请求 */
export interface UpdateInboundRequest {
  quantity?: number;
  operator?: string;
  attachments?: FileAttachment[] | null;
}

/** 入库记录列表响应 */
export type InboundListResponse = PaginatedResponse<InboundRecord>;

/** 入库记录列表查询参数 */
export interface InboundListParams extends PaginationParams {
  productId?: string;
  orderNo?: string;
  inType?: InboundType;
  keyword?: string;
  startDate?: string;
  endDate?: string;
}

/** 入库记录详情响应 */
export interface InboundDetailResponse extends InboundRecord {
  product: Product;
}

// ==================== 出库管理 ====================

/** 出库类型 */
export type OutboundType = 'requisition' | 'transfer' | 'inventory_check' | 'scrap';

/** 出库类型显示名称映射 */
export const OutboundTypeMap: Record<OutboundType, string> = {
  requisition: '领用出库',
  transfer: '调拨出库',
  inventory_check: '盘点出库',
  scrap: '报废',
};

/** 出库货品项 */
export interface OutboundItem {
  stockAfter?: number;
  productId: string;
  productName?: string;
  quantity: number;
  assetLedger?: AssetLedger;
}

export interface PendingOutboundCompletion {
  recordId: string;
  orderNo?: string;
  createdAt: string;
  operator: string;
  productId: string;
  productName: string;
  serialNumber: string;
  quantity: number;
  deviceStatus: string;
  recipientName: string;
  recipientDepartment: string;
}

export interface CompleteOutboundRecipientRequest {
  items: Array<{ productId: string; recipientName: string; recipientDepartment: string; deviceStatus: string }>;
}

/** 出库记录 - 订单级聚合 */
export interface OutboundRecord {
  id: string;
  productId: string;
  productName?: string;
  quantity: number;
  operator: string;
  warehouse?: string;
  remark?: string;
  orderNo?: string;
  outType: OutboundType;
  /** 出库细分类型 */
  outboundType?: string;
  /** 调拨出库：来源仓库 */
  sourceWarehouse?: string;
  attachments: FileAttachment[];
  attachmentCount: number;
  items: OutboundItem[];
  itemCount: number;
  totalQuantity: number;
  createdAt: string;
}

/** 创建出库记录请求 */
export interface CreateOutboundRequest {
  /** Reuse the same key when retrying one create operation. */
  idempotencyKey?: string;
  quickOutbound?: boolean;
  items: OutboundItem[];
  operator: string;
  warehouse?: string;
  remark?: string;
  outType?: OutboundType;
  /** 出库细分类型 */
  outboundType?: string;
  /** 调拨出库：来源仓库 */
  sourceWarehouse?: string;
  attachments?: FileAttachment[];
}

/** 更新出库记录请求 */
export interface UpdateOutboundRequest {
  quantity?: number;
  operator?: string;
  attachments?: FileAttachment[] | null;
}

/** 出库记录列表响应 */
export type OutboundListResponse = PaginatedResponse<OutboundRecord>;

/** 出库记录列表查询参数 */
export interface OutboundListParams extends PaginationParams {
  productId?: string;
  orderNo?: string;
  outType?: OutboundType;
  /** 出库细分类型 */
  outboundType?: string;
  keyword?: string;
  startDate?: string;
  endDate?: string;
}

/** 出库记录详情响应 */
export interface OutboundDetailResponse extends OutboundRecord {
  product: Product;
}

// ==================== 预警中心 ====================

/** 预警类型 */
/** Values currently returned by inventory alerts, plus legacy UI categories. */
export type AlertType = 'out_of_stock' | 'low_stock' | 'outbound_error' | 'data_error' | 'emergency' | 'overstock';

/** 预警记录 */
export interface AlertRecord {
  id: string;
  productId: string;
  productName: string;
  alertType: AlertType;
  currentStock: number;
  safetyStock: number;
  shortAmount: number;
  isRead: boolean;
  isHandled: boolean;
  handledAt?: string;
  createdAt: string;
  updatedAt: string;
}

/** 预警列表查询参数 */
export interface AlertListParams extends PaginationParams {
  alertType?: AlertType;
  isHandled?: boolean;
  isRead?: boolean;
  unreadOnly?: boolean;
  startDate?: string;
  endDate?: string;
}

/** 预警列表响应 */
export type AlertListResponse = PaginatedResponse<AlertRecord>;

/** 预警统计 */
export interface AlertStatistics {
  totalCount: number;
  pendingCount: number;
  emergencyCount: number;
  overstockCount: number;
  thisMonthCount: number;
  handledCount: number;
  handleRate: number;
}

/** 高频预警货品 */
export interface HighFrequencyAlertProduct {
  productId: string;
  productName: string;
  alertCount: number;
  lastAlertAt: string;
}

/** 处理预警请求 */
export interface HandleAlertRequest {
  isHandled: boolean;
}

/** 更新预警状态请求 */
export interface UpdateAlertStatusRequest {
  isRead?: boolean;
  isHandled?: boolean;
}

// ==================== 邮件配置 ====================

/** 邮件配置 */
export interface EmailConfig {
  id: string;
  smtpHost: string;
  smtpPort: number;
  smtpUser: string;
  smtpPass: string;
  fromName?: string;
  fromEmail?: string;
  isSsl: boolean;
  isEnabled: boolean;
  /** 默认收件人邮箱列表 */
  toEmails?: string[];
  /** 自动提醒检查间隔（分钟） */
  reminderInterval?: number;
  /** 触发自动提醒的类型 */
  reminderTypes?: string[];
  /** 每日汇总邮件发送时间，格式HH:MM */
  dailyDigestTime?: string;
  /** 是否启用每日汇总邮件 */
  dailyDigestEnabled?: boolean;
  createdAt: string;
  updatedAt: string;
}

/** 创建邮件配置请求 */
export interface CreateEmailConfigRequest {
  smtpHost: string;
  smtpPort: number;
  smtpUser: string;
  smtpPass: string;
  fromName?: string;
  fromEmail?: string;
  isSsl?: boolean;
  isEnabled?: boolean;
  toEmails?: string[];
  reminderInterval?: number;
  reminderTypes?: string[];
  dailyDigestTime?: string;
  dailyDigestEnabled?: boolean;
}

/** 更新邮件配置请求 */
export interface UpdateEmailConfigRequest {
  smtpHost?: string;
  smtpPort?: number;
  smtpUser?: string;
  smtpPass?: string;
  fromName?: string;
  fromEmail?: string;
  isSsl?: boolean;
  isEnabled?: boolean;
  toEmails?: string[];
  reminderInterval?: number;
  reminderTypes?: string[];
  dailyDigestTime?: string;
  dailyDigestEnabled?: boolean;
}

/** 发送邮件请求 */
export interface SendEmailRequest {
  to: string;
  subject: string;
  content: string;
  isHtml?: boolean;
  /** 可选：自定义 SMTP 配置，如果不传则使用系统配置的 SMTP */
  smtpConfig?: {
    host: string;
    port: number;
    user: string;
    pass: string;
    fromName?: string;
    fromEmail?: string;
    isSsl?: boolean;
  };
}

/** 邮件测试结果 */
export interface EmailTestResult {
  success: boolean;
  message: string;
}

// ==================== 通知设置 ====================

export type EmailProvider = 'emailjs' | 'smtp' | 'feishu';

export interface EmailJSConfig {
  serviceId: string;
  templateId: string;
  publicKey: string;
  toEmails: string;
}

export interface SMTPConfig {
  toEmails: string;
  host: string;
  port: number;
  user: string;
  pass: string;
  isSsl: boolean;
  fromName: string;
  fromEmail: string;
  reminderInterval: number;
  reminderTypes: string[];
  dailyDigestTime: string;
  dailyDigestEnabled: boolean;
}

export interface FeishuConfig {
  webhookUrl: string;
  secret?: string;
  atMobiles?: string;
  atUserIds?: string;
}

export interface NotificationAppState {
  lastNotified?: Record<string, string>;
  emailSent?: string[];
  dailyDigestSent?: string;
}

export interface NotificationSettings {
  id: string;
  notificationEnabled: boolean;
  autoEmailEnabled: boolean;
  emailProvider: EmailProvider;
  emailjsConfig?: EmailJSConfig;
  smtpConfig?: SMTPConfig;
  feishuConfig?: FeishuConfig;
  appState?: NotificationAppState;
  createdAt: string;
  updatedAt: string;
}

export interface UpdateNotificationSettingsRequest {
  notificationEnabled?: boolean;
  autoEmailEnabled?: boolean;
  emailProvider?: EmailProvider;
  emailjsConfig?: EmailJSConfig;
  smtpConfig?: SMTPConfig;
  feishuConfig?: FeishuConfig;
  appState?: NotificationAppState;
}

export interface MigrateLocalStorageRequest {
  notificationEnabled?: boolean;
  emailProvider?: EmailProvider;
  emailjsConfig?: EmailJSConfig;
  smtpConfig?: SMTPConfig;
  feishuConfig?: FeishuConfig;
  autoEmailEnabled?: boolean;
  appState?: NotificationAppState;
}

// ==================== 数据统计 ====================

/** 每日库存统计 */
export interface DailyInventoryStats {
  id: string;
  statDate: string;
  totalInboundQuantity: number;
  totalOutboundQuantity: number;
  alertCount: number;
  createdAt: string;
  updatedAt: string;
}

/** 库存数量趋势数据 */
export interface StockQuantityTrend {
  date: string;
  quantity: number;
}

/** 仓库库存趋势数据 */
export interface WarehouseStockTrend {
  date: string;
  warehouse: string;
  quantity: number;
}

/** 出入库趋势数据 */
export interface InOutboundTrend {
  date: string;
  inbound: number;
  outbound: number;
}

/** 数据统计响应 */
export interface AnalyticsData {
  stockQuantityTrend: StockQuantityTrend[];
  inOutboundTrend: InOutboundTrend[];
  monthlyInbound: number;
  monthlyOutbound: number;
  alertHandleRate: number;
  warehouseStockTrend: WarehouseStockTrend[];
}

/** 数据统计查询参数 */
export interface AnalyticsParams {
  startDate?: string;
  endDate?: string;
}

// ==================== 库存总览统计 ====================

/** 仓库统计项 */
export interface WarehouseStats {
  warehouse: string;
  count: number;
  quantity: number;
}

/** 分类统计项 */
export interface CategoryStats {
  category: string;
  value: number;
  count: number;
}

/** 预警项 */
export interface AlertItem {
  id: string;
  productId: string;
  productName: string;
  alertType: AlertType;
  currentStock: number;
  safetyStock: number;
  shortAmount: number;
  isRead: boolean;
  createdAt: string;
}

/** 库存总览统计响应 */
export interface DashboardStatistics {
  totalStockQuantity: number;
  warehouseValues: WarehouseStats[];
  totalProductCount: number;
  warningProductCount: number;
  overstockProductCount: number;
  todayInbound: number;
  todayOutbound: number;
  categoryDistribution: CategoryStats[];
  warehouseDistribution: CategoryStats[];
}

// ==================== 仓库管理 ====================

export interface Warehouse {
  id: string;
  name: string;
  code: string;
  address?: string;
  manager?: string;
  phone?: string;
  remark?: string;
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CreateWarehouseRequest {
  name: string;
  code: string;
  address?: string;
  manager?: string;
  phone?: string;
  remark?: string;
  isDefault?: boolean;
}

export interface UpdateWarehouseRequest {
  name?: string;
  code?: string;
  address?: string;
  manager?: string;
  phone?: string;
  remark?: string;
  isDefault?: boolean;
}

export interface WarehouseListParams extends PaginationParams {
  keyword?: string;
}

// ==================== 通用响应 ====================

/** 通用操作响应 */
export interface ApiResponse<T = unknown> {
  success: boolean;
  data?: T;
  message?: string;
}

// ==================== 文件服务 ====================

/** TOS 配置 */
export interface TOSConfig {
  bucket?: string;
  bucketName?: string;
  accessKeyId?: string;
  accessKeySecret?: string;
  endpoint?: string;
  region?: string;
  customDomain?: string;
}

/** TOS 数据库存储记录 */
export interface TOSConfigDB {
  id: string;
  enabled: boolean;
  endpoint: string;
  region: string;
  bucketName: string;
  customDomain: string;
  accessKeyId: string;
  accessKeySecret: string;
  createdAt: string;
  updatedAt: string;
}

/** 更新 TOS 配置请求 */
export interface UpdateTOSConfigRequest {
  enabled?: boolean;
  endpoint?: string;
  region?: string;
  bucketName?: string;
  customDomain?: string;
  accessKeyId?: string;
  accessKeySecret?: string;
}

/** 从本地配置迁移 TOS 配置请求 */
export interface MigrateTOSConfigRequest extends UpdateTOSConfigRequest {}

/** 获取签名URL请求 */
export interface GetSignedUrlRequest {
  bucket: string;
  path: string;
  config: TOSConfig;
  expires?: number;
}

/** 获取签名URL响应 */
export interface GetSignedUrlResponse {
  url: string;
  downloadUrl: string;
  expiresIn: number;
  expires?: number;
}

