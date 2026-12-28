import * as XLSX from 'xlsx';
import { toast } from 'sonner';
import { getSignedUrl } from '@/api';
import { getTOSConfig, generateTOSUrl } from '@/utils/storage';

// 入库表模板表头
export const INBOUND_TEMPLATE_HEADERS = ['库存区域', '存放位置', '数量', '资产类型', '资产类别', '资产型号', '资产编号', '序列号', '设备分类', '备注', '入库日期', '入库状态'];

// 出库表模板表头
export const OUTBOUND_TEMPLATE_HEADERS = ['商品编码', '数量', '备注'];

// 验证表头
export function validateHeaders(
  fileHeaders: string[],
  expectedHeaders: string[],
  type: 'inbound' | 'outbound'
): { valid: boolean; error?: string } {
  const normalizedFileHeaders = fileHeaders.map(h => h.trim());
  const normalizedExpectedHeaders = expectedHeaders.map(h => h.trim());

  // 入库台账模板使用资产字段，通过资产型号或资产类别匹配货品
  if (type === 'inbound') {
    const hasAssetTemplate = normalizedFileHeaders.includes('资产型号') && normalizedFileHeaders.includes('数量');
    if (hasAssetTemplate) return { valid: true };
  }
  // 检查必需字段
  const missingFields = normalizedExpectedHeaders.filter(
    h => !normalizedFileHeaders.includes(h)
  );

  if (missingFields.length > 0) {
    const typeName = type === 'inbound' ? '入库' : '出库';
    const oppositeType = type === 'inbound' ? '出库' : '入库';
    return {
      valid: false,
      error: `Excel表头格式错误，缺少字段：${missingFields.join(', ')}。请确认这是${typeName}表模板，不是${oppositeType}表。`,
    };
  }

  // 检查是否有对方特有的字段（防止上传错误）
  if (type === 'inbound') {
    // 入库表不应该有出库表特有的字段组合
    const hasOutboundOnlyFields = OUTBOUND_TEMPLATE_HEADERS.every(h =>
      normalizedFileHeaders.includes(h)
    ) && !normalizedFileHeaders.includes('单价');

    if (hasOutboundOnlyFields) {
      return {
        valid: false,
        error: '检测到这是出库表格式（缺少"单价"字段），请使用入库表模板上传。',
      };
    }
  } else {
    // 出库表不应该有入库表特有的字段
    const hasInboundOnlyFields = normalizedFileHeaders.includes('单价');

    if (hasInboundOnlyFields) {
      return {
        valid: false,
        error: '检测到这是入库表格式（包含"单价"字段），请使用出库表模板上传。',
      };
    }
  }

  return { valid: true };
}

// 解析Excel文件
export async function parseExcelFile(
  file: File,
  type: 'inbound' | 'outbound'
): Promise<{ data: any[]; error?: string }> {
  return new Promise((resolve) => {
    const reader = new FileReader();

    reader.onload = (e) => {
      try {
        const data = e.target?.result;
        if (!data) {
          resolve({ data: [], error: '文件读取失败' });
          return;
        }

        const workbook = XLSX.read(data, { type: 'array' });
        const firstSheetName = workbook.SheetNames[0];
        const worksheet = workbook.Sheets[firstSheetName];

        // 转换为JSON，第一行作为表头
        const jsonData = XLSX.utils.sheet_to_json(worksheet, { header: 1 }) as any[][];

        if (jsonData.length < 2) {
          resolve({ data: [], error: 'Excel文件为空或格式不正确' });
          return;
        }

        // 获取表头
        const headers = jsonData[0] as string[];

        // 验证表头
        const expectedHeaders = type === 'inbound'
          ? INBOUND_TEMPLATE_HEADERS
          : OUTBOUND_TEMPLATE_HEADERS;
        const isAssetInboundTemplate = type === 'inbound' &&
          headers.includes('资产型号') && headers.includes('库存区域');

        const validation = validateHeaders(headers, expectedHeaders, type);
        if (!validation.valid) {
          resolve({ data: [], error: validation.error });
          return;
        }

        // 解析数据行
        const rows: any[] = [];
        const seenCodes = new Set<string>();
        for (let i = 1; i < jsonData.length; i++) {
          const row = jsonData[i];

          const rowData: Record<string, any> = {};
          headers.forEach((header, index) => {
            rowData[header] = row[index];
          });

          // 跳过空行：所有核心字段都为空时跳过
          const code = rowData['商品编码'] || rowData['资产型号'] || rowData['资产类别'];
          const quantity = rowData['数量'];
          const isEmptyRow = !code && !quantity && row.every((cell: any) => cell === undefined || cell === null || String(cell).trim() === '');
          if (row.length === 0 || isEmptyRow) continue;

          // 验证必填字段
          if (!code || String(code).trim() === '') {
            resolve({ data: [], error: `第${i + 1}行商品编码或资产型号不能为空` });
            return;
          }

          const codeStr = String(code).trim();
          if (!isAssetInboundTemplate && seenCodes.has(codeStr)) {
            resolve({ data: [], error: `第${i + 1}行商品编码「${codeStr}」重复，Excel 中不允许出现相同的商品编码` });
            return;
          }
          seenCodes.add(codeStr);

          if (!quantity || isNaN(Number(quantity)) || Number(quantity) <= 0) {
            resolve({ data: [], error: `第${i + 1}行数量必须是大于0的数字` });
            return;
          }

          rows.push(rowData);
        }

        if (rows.length === 0) {
          resolve({ data: [], error: '没有有效的数据行' });
          return;
        }

        resolve({ data: rows });
      } catch (error) {
        resolve({ data: [], error: 'Excel解析失败，请检查文件格式' });
      }
    };

    reader.onerror = () => {
      resolve({ data: [], error: '文件读取失败' });
    };

    reader.readAsArrayBuffer(file);
  });
}

export function triggerExcelDownload(wb: XLSX.WorkBook, fileName: string) {
  const wbout = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  const blob = new Blob([wbout], { type: 'application/octet-stream' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// 下载模板
export function downloadTemplate(type: 'inbound' | 'outbound') {
  const headers = type === 'inbound'
    ? INBOUND_TEMPLATE_HEADERS
    : OUTBOUND_TEMPLATE_HEADERS;

  const sampleData = type === 'inbound'
    ? [
        ['三楼弱电间', '地面', 1, '桌面设备', '打印机', '打印机', '', '', '', '', '20251218', ''],
        ['三楼弱电间', '地面', 1, '桌面设备', '打印机', '打印机', '', '', '', '', '20251218', ''],
        ['三楼弱电间', '地面', 1, '桌面设备', '打印机', '打印机', '', '', '', '', '20251218', ''],
      ]
    : [
        ['SKU-819', 50, '示例备注'],
        ['SKU-820', 100, ''],
        ['SKU-821', 80, ''],
      ];

  const ws = XLSX.utils.aoa_to_sheet([headers, ...sampleData]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, type === 'inbound' ? '入库明细' : '出库表');

  const fileName = type === 'inbound' ? '入库表模板.xlsx' : '出库表模板.xlsx';
  triggerExcelDownload(wb, fileName);
}

// 导出表头定义
export const EXPORT_HEADERS = {
  inbound: ['订单号', '货品名称', '数量', '库房区域', '经办人', '附件', '时间'],
  outbound: ['订单号', '货品名称', '数量', '库房区域', '经办人', '附件', '时间'],
};

// 导出数据项类型
export interface ExportRecord {
  orderNo: string;
  productName: string;
  quantity: number;
  warehouse: string;
  operator: string;
  attachments: { bucket_id?: string; download_url?: string; file_path?: string }[];
  attachmentCount: number;
  createdAt: string;
}

/**
 * 获取附件的签名URL或访问URL
 */
async function getAttachmentSignedUrl(
  attachment: { bucket_id?: string; file_path?: string; download_url?: string }
): Promise<string> {
  // 如果已有直接的下载URL，直接使用
  if (attachment.download_url) {
    return attachment.download_url;
  }

   const config = await getTOSConfig();
  // 如果是当前配置的TOS，尝试获取签名URL
  if (config?.enabled && config.bucketName === attachment.bucket_id && attachment.file_path) {
    try {
      const result = await getSignedUrl(
        attachment.bucket_id,
        attachment.file_path
      );
      return result.url;
    } catch (error) {
      // 如果获取签名URL失败，返回普通URL
       return generateTOSUrl(config, attachment.file_path);
    }
  }

  // 其他情况返回文件路径或本地下载链接
  if (attachment.file_path && attachment.bucket_id) {
    return `/api/file/download?bucket=${attachment.bucket_id}&path=${encodeURIComponent(attachment.file_path)}`;
  }

  return '';
}

// 导出数据
export async function exportToExcel(
  data: ExportRecord[],
  type: 'inbound' | 'outbound',
  filename?: string
) {
  const headers = EXPORT_HEADERS[type];

  // 收集所有需要获取签名URL的附件
  const attachmentPromises: Promise<{ index: number; urls: string }>[] = [];

  data.forEach((item, index) => {
    if (item.attachments && item.attachments.length > 0) {
      attachmentPromises.push(
        (async () => {
          const urls = await Promise.all(
            item.attachments.map(att => getAttachmentSignedUrl(att))
          );
          return { index, urls: urls.filter(url => url).join('\n') };
        })()
      );
    }
  });

  // 并行获取所有附件的签名URL
  const attachmentResults = await Promise.all(attachmentPromises);
  const attachmentUrlMap = new Map<number, string>();
  attachmentResults.forEach(result => {
    attachmentUrlMap.set(result.index, result.urls);
  });

  // 转换数据格式 - 每个货品一行
  const rows: (string | number)[][] = [];
  data.forEach((item, index) => {
    // 获取附件URL
    const attachmentUrls = attachmentUrlMap.get(index) || '无';

    rows.push([
      item.orderNo || '',
      item.productName || '',
      item.quantity || 0,
      item.warehouse || '',
      item.operator || '',
      attachmentUrls,
      item.createdAt || '',
    ]);
  });

  const ws = XLSX.utils.aoa_to_sheet([headers, ...rows]);

  // 设置列宽
  ws['!cols'] = [
    { wch: 18 }, // 订单号
    { wch: 30 }, // 货品名称
    { wch: 10 }, // 数量
    { wch: 15 }, // 仓库
    { wch: 12 }, // 入库人/出库人
    { wch: 80 }, // 附件链接（更宽以容纳长URL）
    { wch: 20 }, // 时间
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, type === 'inbound' ? '入库记录' : '出库记录');

  const fileName = filename || (type === 'inbound' ? '入库记录导出.xlsx' : '出库记录导出.xlsx');
  triggerExcelDownload(wb, fileName);
  toast.success('导出成功');
}

// ==================== 产品批量导入 ====================

// 产品导入模板表头
import { inventoryColumns, type AssetLedger } from '@shared/api.interface';

export interface ProductImportItem {
  name: string;
  code: string;
  category: string;
  currentStock: number;
  assetLedger: AssetLedger;
}

export function downloadProductTemplate() {
  const sample: (string | number)[] = ['\u4e09\u697c\u5f31\u7535\u95f4', '\u5730\u9762', 1, '\u684c\u9762\u8bbe\u5907', '\u6253\u5370\u673a', '\u6253\u5370\u673a', '', '', '', '20251218', '', '', '', '', '', '', ''];
  const ws = XLSX.utils.aoa_to_sheet([[...inventoryColumns], sample]);
  ws['!autofilter'] = { ref: ws['!ref']! };
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, '\u8d27\u54c1\u7ba1\u7406');
  triggerExcelDownload(wb, '\u8d27\u54c1\u7ba1\u7406\u8868\u6a21\u677f.xlsx');
}

export async function parseProductExcelFile(file: File): Promise<{ data: ProductImportItem[]; error?: string }> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const raw = event.target?.result;
        if (!raw) return resolve({ data: [], error: '\u6587\u4ef6\u8bfb\u53d6\u5931\u8d25' });
        const workbook = XLSX.read(raw, { type: 'array', cellDates: false });
        const worksheet = workbook.Sheets[workbook.SheetNames[0]];
        const rows = XLSX.utils.sheet_to_json(worksheet, { header: 1, defval: '' }) as unknown[][];
        const headerIndex = rows.findIndex((row, index) => index < 12 && inventoryColumns.every((column) => row.some((cell) => String(cell).trim() === column)));
        if (headerIndex < 0) return resolve({ data: [], error: `\u672a\u627e\u5230\u8d27\u54c1\u8868\u7684\u5b8c\u6574\u8868\u5934\uff08${inventoryColumns.join('\u3001')}\uff09` });
        const headers = rows[headerIndex].map((cell) => String(cell).trim());
        const data: ProductImportItem[] = [];
        for (let i = headerIndex + 1; i < rows.length; i++) {
          const row = rows[i];
          if (!row.some((cell) => String(cell ?? '').trim())) continue;
          const source: Record<string, string> = {};
          headers.forEach((header, index) => { source[header] = String(row[index] ?? '').trim(); });
          const quantity = Number(source['\u6570\u91cf'] || 0);
          if (!Number.isSafeInteger(quantity) || quantity < 0) return resolve({ data: [], error: `\u7b2c ${i + 1} \u884c\u6570\u91cf\u5fc5\u987b\u662f\u975e\u8d1f\u6574\u6570` });
          const name = source['\u8d44\u4ea7\u578b\u53f7'] || source['\u8d44\u4ea7\u7c7b\u522b'] || source['\u8d44\u4ea7\u7f16\u53f7'] || `\u672a\u547d\u540d\u8d44\u4ea7\uff08\u7b2c${i + 1}\u884c\uff09`;
          const code = source['\u8d44\u4ea7\u7f16\u53f7'] || source['\u5e8f\u5217\u53f7'] || `MASTER-ROW-${String(i + 1).padStart(5, '0')}`;
          const assetLedger = Object.fromEntries(inventoryColumns.filter((column) => column !== '\u6570\u91cf').map((column) => [column, source[column] || ''])) as AssetLedger;
          data.push({ name, code, category: source['\u8d44\u4ea7\u7c7b\u522b'] || '', currentStock: quantity, assetLedger });
        }
        resolve(data.length ? { data } : { data: [], error: '\u8868\u683c\u4e2d\u6ca1\u6709\u6709\u6548\u6570\u636e\u884c' });
      } catch {
        resolve({ data: [], error: 'Excel \u89e3\u6790\u5931\u8d25\uff0c\u8bf7\u68c0\u67e5\u6587\u4ef6\u683c\u5f0f' });
      }
    };
    reader.onerror = () => resolve({ data: [], error: '\u6587\u4ef6\u8bfb\u53d6\u5931\u8d25' });
    reader.readAsArrayBuffer(file);
  });
}
