import { getTOSConfig as fetchTOSConfigFromAPI } from '@/api';
import type { TOSConfigDB, FileAttachment } from '@shared/api.interface';

export type TOSConfig = Pick<
  TOSConfigDB,
  'enabled' | 'endpoint' | 'accessKeyId' | 'accessKeySecret' | 'bucketName' | 'region' | 'customDomain'
>;

export interface UploadResult {
  bucket_id: string;
  file_path: string;
  download_url: string;
}

// In-memory cache — TOS 配置仅保存在内存中，不落盘
let tosConfigCache: TOSConfig | null = null;
let tosConfigLoading: Promise<TOSConfig | null> | null = null;

/**
 * 从后端 API 异步获取 TOS 配置（带内存缓存）
 * 配置仅保存在内存中，不写入 localStorage，避免密钥明文落盘
 */
export async function getTOSConfig(): Promise<TOSConfig | null> {
  if (tosConfigCache !== null) {
    return tosConfigCache;
  }
  if (tosConfigLoading) {
    return tosConfigLoading;
  }
  tosConfigLoading = (async () => {
    try {
      const dbConfig = await fetchTOSConfigFromAPI();
      if (dbConfig) {
        tosConfigCache = {
          enabled: dbConfig.enabled,
          endpoint: dbConfig.endpoint,
          accessKeyId: dbConfig.accessKeyId,
          accessKeySecret: dbConfig.accessKeySecret,
          bucketName: dbConfig.bucketName,
          region: dbConfig.region,
          customDomain: dbConfig.customDomain,
        };
      }
      return tosConfigCache;
    } finally {
      tosConfigLoading = null;
    }
  })();
  return tosConfigLoading;
}

/**
 * 清除 TOS 配置缓存（保存配置后调用，确保下次读取最新值）
 */
export function clearTOSConfigCache(): void {
  tosConfigCache = null;
  tosConfigLoading = null;
}

export function buildTOSEndpoint(config: TOSConfig): string {
  let endpoint = config.endpoint.trim();

  // 如果用户输入的 endpoint 不包含协议，添加 https://
  if (!endpoint.startsWith('http://') && !endpoint.startsWith('https://')) {
    endpoint = 'https://' + endpoint;
  }

  // 移除末尾的斜杠
  endpoint = endpoint.replace(/\/$/, '');

  // 如果 endpoint 不包含 bucket 名称，构建完整的 endpoint
  // 火山云TOS标准格式: https://bucketName.endpoint
  if (!endpoint.includes(config.bucketName)) {
    // 提取域名部分
    const url = new URL(endpoint);
    const hostname = url.hostname;

    // 如果 hostname 是 tos-cn-xx.volces.com 格式，需要加上 bucket
    if (hostname.includes('volces.com') && !hostname.startsWith(config.bucketName)) {
      endpoint = `${url.protocol}//${config.bucketName}.${hostname}`;
    }
  }

  return endpoint;
}

export function generateTOSUrl(config: TOSConfig, filePath: string): string {
  if (config.customDomain) {
    return `${config.customDomain.replace(/\/$/, '')}/${filePath}`;
  }

  const endpoint = buildTOSEndpoint(config);
  return `${endpoint}/${filePath}`;
}

export async function uploadToTOS(
  config: TOSConfig,
  file: File
): Promise<UploadResult> {
  const date = new Date().toISOString().split('T')[0];
  const fileName = `${Date.now()}-${file.name}`;
  const filePath = `uploads/${date}/${fileName}`;

  const policyText = {
    expiration: new Date(Date.now() + 3600 * 1000).toISOString(),
    conditions: [
      { bucket: config.bucketName },
      ['content-length-range', 0, 104857600],
      ['eq', '$key', filePath],
    ],
  };

  const policy = btoa(JSON.stringify(policyText));
  const signature = await generateSignature(policy, config.accessKeySecret);

  const formData = new FormData();
  formData.append('key', filePath);
  formData.append('AccessKeyId', config.accessKeyId);
  formData.append('policy', policy);
  formData.append('signature', signature);
  formData.append('Content-Type', file.type);
  formData.append('file', file);

  const endpoint = buildTOSEndpoint(config);

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      body: formData,
      mode: 'cors',
    });

    if (!response.ok && response.status !== 204) {
      const errorText = await response.text().catch(() => '未知错误');
      throw new Error(`上传失败 (${response.status}): ${errorText || response.statusText}`);
    }

    const downloadUrl = generateTOSUrl(config, filePath);

    return {
      bucket_id: config.bucketName,
      file_path: filePath,
      download_url: downloadUrl,
    };
  } catch (error: any) {
    if (error.name === 'TypeError' && error.message === 'Failed to fetch') {
      throw new Error(
        '网络请求失败，可能原因：\n' +
        '1. TOS Endpoint 配置错误\n' +
        '2. Bucket 跨域配置未开启\n' +
        '3. 网络连接问题\n' +
        '请检查TOS配置并确保Bucket已配置CORS。'
      );
    }
    throw error;
  }
}

async function generateSignature(policy: string, accessKeySecret: string): Promise<string> {
  const encoder = new TextEncoder();
  const keyData = encoder.encode(accessKeySecret);
  const messageData = encoder.encode(policy);

  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    keyData,
    { name: 'HMAC', hash: 'SHA-1' },
    false,
    ['sign']
  );

  const signature = await crypto.subtle.sign('HMAC', cryptoKey, messageData);
  return btoa(String.fromCharCode(...new Uint8Array(signature)));
}

/**
 * 获取附件的访问URL（同步版本，优先使用已有 download_url）
 * 注意：同步版本不查询后端 TOS 配置，TOS 私桶场景请用 useSignedUrl hook
 */
export function getAttachmentUrlSync(attachment: FileAttachment | null): string | null {
  if (!attachment) return null;
  if (attachment.download_url) return attachment.download_url;
  return `/api/file/download?bucket=${attachment.bucket_id}&path=${encodeURIComponent(attachment.file_path)}`;
}
