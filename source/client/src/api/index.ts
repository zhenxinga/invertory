import { logger } from '@lark-apaas/client-toolkit/logger';
import { axiosForBackend } from '@lark-apaas/client-toolkit/utils/getAxiosForBackend';
import type { AxiosRequestConfig } from 'axios';

async function backendRequest(config: AxiosRequestConfig) {
  try { return await axiosForBackend(config); }
  catch (error) {
    const status = (error as { response?: { status?: number } })?.response?.status;
    const url = (config as { url?: string })?.url || '';
    if (status === 401 && !url.includes('/api/local-auth/')) window.dispatchEvent(new CustomEvent('local-auth-required', { detail: { url } }));
    throw error;
  }
}

function extractApiError(error: unknown): string {
  const e = error as any;
  const data = e?.response?.data ?? e?.data;
  if (typeof data?.error?.message === 'string') return data.error.message;
  if (typeof data?.message === 'string') return data.message;
  if (typeof e?.message === 'string') return e.message;
  return '请求失败';
}

function assertSuccess(response: any): any {
  const data = response?.data;
  if (data?.error) {
    const err = new Error(data.error.message || '请求失败');
    (err as any).response = { data };
    throw err;
  }
  return data;
}
import type {
  CreateProductRequest,
  UpdateProductRequest,
  ProductListParams,
  ProductListResponse,
  PendingOutboundCompletion,
  CompleteOutboundRecipientRequest,
  Product,
  CreateInboundRequest,
  UpdateInboundRequest,
  InboundListParams,
  InboundListResponse,
  InboundRecord,
  CreateOutboundRequest,
  UpdateOutboundRequest,
  OutboundListParams,
  OutboundListResponse,
  OutboundRecord,
  GetSignedUrlResponse,
   TOSConfig,
  DashboardStatistics,
  AlertItem,
  AlertRecord,
  AlertListParams,
  AlertListResponse,
  AlertStatistics,
  HighFrequencyAlertProduct,
  HandleAlertRequest,
  EmailConfig,
  CreateEmailConfigRequest,
  UpdateEmailConfigRequest,
  SendEmailRequest,
  EmailTestResult,
  AnalyticsData,
  AnalyticsParams,
  SellableDaysThresholdConfig,
  UpdateThresholdConfigRequest,
  Warehouse,
  CreateWarehouseRequest,
  UpdateWarehouseRequest,
  WarehouseListParams,
  PaginatedResponse,
  NotificationSettings,
  UpdateNotificationSettingsRequest,
  MigrateLocalStorageRequest,
   TOSConfigDB,
   UpdateTOSConfigRequest,
   MigrateTOSConfigRequest,
  ProductWarehouseStockResponse,
} from '@shared/api.interface';

// ==================== 货品管理 API ====================

export async function getProducts(params: ProductListParams): Promise<ProductListResponse> {
  try {
    const response = await backendRequest({
      url: '/api/products',
      method: 'GET',
      params,
    });
    return assertSuccess(response);
  } catch (error) {
    logger.error('获取货品列表失败', error);
    throw error;
  }
}

export interface StocktakeItem { id: string; productId: string; productName?: string; productCode?: string; bookQuantity: number; actualQuantity?: number | null; differenceQuantity?: number | null; reason?: string | null; }
export interface Stocktake { id: string; orderNo: string; warehouse?: string | null; status: string; remark?: string | null; createdBy?: string | null; operatorId?: string | null; reviewerId?: string | null; items?: StocktakeItem[]; createdAt?: string; submittedAt?: string | null; approvedAt?: string | null; reviewedAt?: string | null; }
export async function getStocktakes(): Promise<Stocktake[]> { return assertSuccess(await backendRequest({ url: '/api/stocktakes', method: 'GET' })); }
export async function getStocktake(id: string): Promise<Stocktake> { return assertSuccess(await backendRequest({ url: `/api/stocktakes/${id}`, method: 'GET' })); }
export async function createStocktake(data: { warehouse?: string; remark?: string; operatorId?: string; reviewerId?: string }): Promise<Stocktake> { return assertSuccess(await backendRequest({ url: '/api/stocktakes', method: 'POST', data })); }
export async function updateStocktakeItem(id: string, itemId: string, data: { actualQuantity: number; reason?: string }): Promise<StocktakeItem> { return assertSuccess(await backendRequest({ url: `/api/stocktakes/${id}/items/${itemId}`, method: 'PATCH', data })); }
export async function approveStocktake(id: string): Promise<Stocktake> { return assertSuccess(await backendRequest({ url: `/api/stocktakes/${id}/approve`, method: 'POST' })); }
export async function submitStocktake(id: string): Promise<Stocktake> { return assertSuccess(await backendRequest({ url: `/api/stocktakes/${id}/submit`, method: 'POST' })); }
export async function confirmStocktake(id: string): Promise<Stocktake> { return assertSuccess(await backendRequest({ url: `/api/stocktakes/${id}/confirm`, method: 'POST' })); }
export async function cancelStocktake(id: string): Promise<Stocktake> { return assertSuccess(await backendRequest({ url: `/api/stocktakes/${id}/cancel`, method: 'POST' })); }

export interface InventorySummaryItem { skuCode?: string; productName: string; totalCount: number; availableCount: number; safetyStock: number; shortage: number; alertStatus: 'normal' | 'low_stock' | 'out_of_stock'; productIds: string[]; }
export async function getInventorySummary(): Promise<InventorySummaryItem[]> { return assertSuccess(await backendRequest({ url: '/api/alerts/inventory-summary', method: 'GET' })); }

export async function getProduct(id: string): Promise<Product> {
  try {
    const response = await backendRequest({
      url: `/api/products/${id}`,
      method: 'GET',
    });
    return assertSuccess(response);
  } catch (error) {
    logger.error('获取货品详情失败', error);
    throw error;
  }
}

export async function createProduct(data: CreateProductRequest): Promise<Product> {
  try {
    const response = await backendRequest({
      url: '/api/products',
      method: 'POST',
      data,
    });
    return assertSuccess(response);
  } catch (error) {
    logger.error('创建货品失败', error);
    throw error;
  }
}

export async function updateProduct(id: string, data: UpdateProductRequest): Promise<Product> {
  try {
    const response = await backendRequest({
      url: `/api/products/${id}`,
      method: 'PATCH',
      data,
    });
    return assertSuccess(response);
  } catch (error) {
    logger.error('更新货品失败', error);
    throw error;
  }
}

export async function deleteProduct(id: string): Promise<void> {
  try {
    const response = await backendRequest({
      url: `/api/products/${id}`,
      method: 'DELETE',
    });
    assertSuccess(response);
  } catch (error) {
    logger.error('删除货品失败', error);
    throw error;
  }
}

export async function deleteProducts(ids: string[]): Promise<{ deleted: string[]; failed: { id: string; reason: string }[] }> {
  try {
    const response = await backendRequest({ url: '/api/products/batch-delete', method: 'POST', data: { ids } });
    return assertSuccess(response);
  } catch (error) {
    logger.error('批量删除货品失败', error);
    throw error;
  }
}

export async function getProductWarehouseStock(productId: string): Promise<ProductWarehouseStockResponse> {
  try {
    const response = await backendRequest({
      url: `/api/products/${productId}/warehouse-stock`,
      method: 'GET',
    });
    return assertSuccess(response);
  } catch (error) {
    logger.error('获取货品仓库库存失败', error);
    throw error;
  }
}

// ==================== 入库管理 API ====================

export async function getInbounds(params: InboundListParams): Promise<InboundListResponse> {
  try {
    const response = await backendRequest({
      url: '/api/inbounds',
      method: 'GET',
      params,
    });
    return assertSuccess(response);
  } catch (error) {
    logger.error('获取入库列表失败', error);
    throw error;
  }
}

export async function getInbound(id: string): Promise<InboundRecord> {
  try {
    const response = await backendRequest({
      url: `/api/inbounds/${id}`,
      method: 'GET',
    });
    return assertSuccess(response);
  } catch (error) {
    logger.error('获取入库详情失败', error);
    throw error;
  }
}

export async function createInbound(data: CreateInboundRequest): Promise<InboundRecord> {
  try {
    const response = await backendRequest({
      url: '/api/inbounds',
      method: 'POST',
      data,
    });
    return assertSuccess(response);
  } catch (error) {
    logger.error('创建入库失败', error);
    throw error;
  }
}

export async function updateInbound(id: string, data: UpdateInboundRequest): Promise<InboundRecord> {
  try {
    const response = await backendRequest({
      url: `/api/inbounds/${id}`,
      method: 'PATCH',
      data,
    });
    return assertSuccess(response);
  } catch (error) {
    logger.error('更新入库失败', error);
    throw error;
  }
}

export async function deleteInbound(id: string): Promise<void> {
  try {
    const response = await backendRequest({
      url: `/api/inbounds/${id}`,
      method: 'DELETE',
    });
    assertSuccess(response);
  } catch (error) {
    logger.error('删除入库失败', error);
    throw error;
  }
}

// ==================== 出库管理 API ====================

export async function getOutbounds(params: OutboundListParams): Promise<OutboundListResponse> {
  try {
    const response = await backendRequest({
      url: '/api/outbounds',
      method: 'GET',
      params,
    });
    return assertSuccess(response);
  } catch (error) {
    logger.error('获取出库列表失败', error);
    throw error;
  }
}

export async function getOutbound(id: string): Promise<OutboundRecord> {
  try {
    const response = await backendRequest({
      url: `/api/outbounds/${id}`,
      method: 'GET',
    });
    return assertSuccess(response);
  } catch (error) {
    logger.error('获取出库详情失败', error);
    throw error;
  }
}

export async function createOutbound(data: CreateOutboundRequest): Promise<OutboundRecord> {
  try {
    const response = await backendRequest({
      url: '/api/outbounds',
      method: 'POST',
      data,
    });
    return assertSuccess(response);
  } catch (error) {
    logger.error('创建出库失败', error);
    throw error;
  }
}

export async function quickOutbound(productId: string, idempotencyKey: string): Promise<OutboundRecord> {
  const response = await backendRequest({ url: '/api/outbounds/quick', method: 'POST', data: { productId, idempotencyKey } });
  return assertSuccess(response);
}

export async function getPendingOutboundCompletion(): Promise<PendingOutboundCompletion[]> {
  const response = await backendRequest({ url: '/api/outbounds/pending-completion', method: 'GET' });
  return assertSuccess(response);
}

export async function completeOutboundRecipients(id: string, data: CompleteOutboundRecipientRequest): Promise<OutboundRecord> {
  const response = await backendRequest({ url: `/api/outbounds/${encodeURIComponent(id)}/completion`, method: 'PATCH', data });
  return assertSuccess(response);
}

export async function updateOutbound(id: string, data: UpdateOutboundRequest): Promise<OutboundRecord> {
  try {
    const response = await backendRequest({
      url: `/api/outbounds/${id}`,
      method: 'PATCH',
      data,
    });
    return assertSuccess(response);
  } catch (error) {
    logger.error('更新出库失败', error);
    throw error;
  }
}

export async function deleteOutbound(id: string): Promise<void> {
  try {
    const response = await backendRequest({
      url: `/api/outbounds/${id}`,
      method: 'DELETE',
    });
    assertSuccess(response);
  } catch (error) {
    logger.error('删除出库失败', error);
    throw error;
  }
}

// ==================== 文件上传 API ====================

export async function getSignedUrl(bucketId: string, filePath: string, expires?: number): Promise<GetSignedUrlResponse> {
  try {
    const response = await backendRequest({
      url: '/api/file/signed-url',
      method: 'GET',
      params: { bucketId, filePath, expires },
    });
    return assertSuccess(response);
  } catch (error) {
    logger.error('获取签名URL失败', error);
    throw error;
  }
}

// ==================== 仪表盘 API ====================

export async function getDashboardStatistics(): Promise<DashboardStatistics> {
  try {
    const response = await backendRequest({
      url: '/api/dashboard/statistics',
      method: 'GET',
    });
    return assertSuccess(response);
  } catch (error) {
    logger.error('获取仪表盘统计失败', error);
    throw error;
  }
}

export async function getDashboardAlerts(): Promise<AlertRecord[]> {
  return getAlerts({ page: 1, pageSize: 5, unreadOnly: true }).then(r => r.items as AlertRecord[]);
}

// ==================== 预警中心 API ====================

export async function syncAlerts(): Promise<{ success: boolean; message: string }> {
  try {
    const response = await backendRequest({
      url: '/api/alerts/sync',
      method: 'POST',
    });
    return assertSuccess(response);
  } catch (error) {
    logger.error('同步预警数据失败', error);
    throw error;
  }
}

export async function getAlerts(params: AlertListParams): Promise<AlertListResponse> {
  try {
    const response = await backendRequest({
      url: '/api/alerts',
      method: 'GET',
      params,
    });
    return assertSuccess(response);
  } catch (error) {
    logger.error('获取预警列表失败', error);
    throw error;
  }
}

export async function handleAlert(id: string, data: HandleAlertRequest): Promise<AlertItem> {
  try {
    const response = await backendRequest({
      url: `/api/alerts/${id}/handle`,
      method: 'PATCH',
      data,
    });
    return assertSuccess(response);
  } catch (error) {
    logger.error('处理预警失败', error);
    throw error;
  }
}

export async function markAlertAsRead(id: string): Promise<AlertItem> {
  try {
    const response = await backendRequest({
      url: `/api/alerts/${id}/read`,
      method: 'PATCH',
    });
    return assertSuccess(response);
  } catch (error) {
    logger.error('标记预警已读失败', error);
    throw error;
  }
}

export async function getAlertStatistics(): Promise<AlertStatistics> {
  try {
    const response = await backendRequest({
      url: '/api/alerts/statistics',
      method: 'GET',
    });
    return assertSuccess(response);
  } catch (error) {
    logger.error('获取预警统计失败', error);
    throw error;
  }
}

export async function getHighFrequencyAlertProducts(): Promise<HighFrequencyAlertProduct[]> {
  try {
    const response = await backendRequest({
      url: '/api/alerts/high-frequency',
      method: 'GET',
    });
    return assertSuccess(response);
  } catch (error) {
    logger.error('获取高频预警货品失败', error);
    throw error;
  }
}

// ==================== 邮件配置 API ====================

export async function getEmailConfig(): Promise<EmailConfig | null> {
  try {
    const response = await backendRequest({
      url: '/api/email/config',
      method: 'GET',
    });
    return assertSuccess(response);
  } catch (error) {
    logger.error('获取邮件配置失败', error);
    throw error;
  }
}

export async function createEmailConfig(data: CreateEmailConfigRequest): Promise<EmailConfig> {
  try {
    const response = await backendRequest({
      url: '/api/email/config',
      method: 'POST',
      data,
    });
    return assertSuccess(response);
  } catch (error) {
    logger.error('创建邮件配置失败', error);
    throw error;
  }
}

export async function updateEmailConfig(data: UpdateEmailConfigRequest): Promise<EmailConfig> {
  try {
    const response = await backendRequest({
      url: '/api/email/config',
      method: 'PATCH',
      data,
    });
    return assertSuccess(response);
  } catch (error) {
    logger.error('更新邮件配置失败', error);
    throw error;
  }
}

export async function testEmailConfig(): Promise<EmailTestResult> {
  try {
    const response = await backendRequest({
      url: '/api/email/test',
      method: 'POST',
    });
    return assertSuccess(response);
  } catch (error) {
    logger.error('测试邮件配置失败', error);
    throw error;
  }
}

export async function sendEmail(data: SendEmailRequest): Promise<void> {
  try {
    await backendRequest({
      url: '/api/email/send',
      method: 'POST',
      data,
    });
  } catch (error) {
    logger.error('发送邮件失败', error);
    throw error;
  }
}

// ==================== 统计分析 API ====================

export async function getAnalytics(params?: AnalyticsParams): Promise<AnalyticsData> {
  try {
    const response = await backendRequest({
      url: '/api/analytics',
      method: 'GET',
      params,
    });
    return assertSuccess(response);
  } catch (error) {
    logger.error('获取统计数据失败', error);
    throw error;
  }
}

// ==================== 仓库管理 API ====================

export async function getWarehouses(params: WarehouseListParams): Promise<PaginatedResponse<Warehouse>> {
  try {
    const response = await backendRequest({
      url: '/api/warehouses',
      method: 'GET',
      params,
    });
    return assertSuccess(response);
  } catch (error) {
    logger.error('获取仓库列表失败', error);
    throw error;
  }
}

export async function getWarehouseAreas(): Promise<string[]> {
  const response = await backendRequest({ url: '/api/warehouses/list/areas', method: 'GET' });
  return assertSuccess(response);
}

export async function getWarehouse(id: string): Promise<Warehouse> {
  try {
    const response = await backendRequest({
      url: `/api/warehouses/${id}`,
      method: 'GET',
    });
    return assertSuccess(response);
  } catch (error) {
    logger.error('获取仓库详情失败', error);
    throw error;
  }
}

export async function createWarehouse(data: CreateWarehouseRequest): Promise<Warehouse> {
  try {
    const response = await backendRequest({
      url: '/api/warehouses',
      method: 'POST',
      data,
    });
    return assertSuccess(response);
  } catch (error) {
    logger.error('创建仓库失败', error);
    throw error;
  }
}

export async function updateWarehouse(id: string, data: UpdateWarehouseRequest): Promise<Warehouse> {
  try {
    const response = await backendRequest({
      url: `/api/warehouses/${id}`,
      method: 'PATCH',
      data,
    });
    return assertSuccess(response);
  } catch (error) {
    logger.error('更新仓库失败', error);
    throw error;
  }
}

export async function deleteWarehouse(id: string): Promise<void> {
  try {
    const response = await backendRequest({
      url: `/api/warehouses/${id}`,
      method: 'DELETE',
    });
    assertSuccess(response);
  } catch (error) {
    logger.error('删除仓库失败', error);
    throw error;
  }
}

// ==================== 通知设置 API ====================

export async function getNotificationSettings(): Promise<NotificationSettings | null> {
  try {
    const response = await backendRequest({
      url: '/api/notifications/settings',
      method: 'GET',
    });
    return assertSuccess(response);
  } catch (error) {
    logger.error('获取通知设置失败', error);
    throw error;
  }
}

export async function updateNotificationSettings(data: UpdateNotificationSettingsRequest): Promise<NotificationSettings> {
  try {
    const response = await backendRequest({
      url: '/api/notifications/settings',
      method: 'POST',
      data,
    });
    return assertSuccess(response);
  } catch (error) {
    logger.error('更新通知设置失败', error);
    throw error;
  }
}

export async function migrateLocalStorage(data: MigrateLocalStorageRequest): Promise<void> {
  try {
    await backendRequest({
      url: '/api/notifications/migrate',
      method: 'POST',
      data,
    });
  } catch (error) {
    logger.error('迁移本地存储失败', error);
    throw error;
  }
}

 // ==================== TOS 配置 API ====================

 export async function getTOSConfig(): Promise<TOSConfigDB | null> {
   try {
     const response = await backendRequest({
       url: '/api/file/config/tos',
       method: 'GET',
     });
     return assertSuccess(response);
   } catch (error) {
     logger.error('获取TOS配置失败', error);
     throw error;
   }
 }

 export async function saveTOSConfig(data: UpdateTOSConfigRequest): Promise<TOSConfigDB> {
   try {
     const response = await backendRequest({
       url: '/api/file/config/tos',
       method: 'POST',
       data,
     });
     return assertSuccess(response);
   } catch (error) {
     logger.error('保存TOS配置失败', error);
     throw error;
   }
 }

 export async function migrateTOSConfig(data: MigrateTOSConfigRequest): Promise<void> {
   try {
     await backendRequest({
       url: '/api/file/config/tos/migrate',
       method: 'POST',
       data,
     });
   } catch (error) {
     logger.error('迁移TOS配置失败', error);
     throw error;
   }
 }

// ==================== 系统配置 API ====================

export async function getThresholdConfig(): Promise<SellableDaysThresholdConfig> {
  try {
    const response = await backendRequest({
      url: '/api/system-config/threshold',
      method: 'GET',
    });
    return assertSuccess(response);
  } catch (error) {
    logger.error('获取预警阈值配置失败', error);
    throw error;
  }
}

export async function updateThresholdConfig(data: UpdateThresholdConfigRequest): Promise<SellableDaysThresholdConfig> {
  try {
    const response = await backendRequest({
      url: '/api/system-config/threshold',
      method: 'POST',
      data,
    });
    return assertSuccess(response);
  } catch (error) {
    logger.error('更新预警阈值配置失败', error);
    throw error;
  }
}
