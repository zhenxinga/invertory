import { useState, useEffect, useCallback } from 'react';
import type { FileAttachment } from '@shared/api.interface';
import { getSignedUrl } from '@/api';
import { getTOSConfig, generateTOSUrl, type TOSConfig } from '@/utils/storage';

interface UseSignedUrlResult {
  url: string | null;
  loading: boolean;
  error: Error | null;
  refresh: () => void;
}

/**
 * 获取附件签名URL的Hook
 * @param attachment 附件信息
 * @param expires 签名URL过期时间（秒），默认3600
 * @returns 签名URL及状态
 */
export function useSignedUrl(
  attachment: FileAttachment | null,
  expires?: number
): UseSignedUrlResult {
  const [url, setUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [tosConfig, setTosConfig] = useState<TOSConfig | null>(null);

  const refresh = useCallback(() => {
    setRefreshKey(k => k + 1);
  }, []);

  // 异步加载 TOS 配置（从后端，内存缓存）
  useEffect(() => {
    let cancelled = false;
    getTOSConfig().then(config => {
      if (!cancelled) setTosConfig(config);
    }).catch(() => {
      if (!cancelled) setTosConfig(null);
    });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!attachment) {
      setUrl(null);
      return;
    }

     // 如果已有直接的下载URL且不是火山云TOS，直接使用
     if (attachment.download_url && !attachment.download_url.includes('volces.com')) {
      setUrl(attachment.download_url);
      return;
    }

    // 判断是否为当前 TOS bucket
     const isCurrentTOS = tosConfig?.enabled && tosConfig.bucketName === attachment.bucket_id;

     // 如果不是当前TOS且没有download_url，使用本地下载链接
     if (!isCurrentTOS && !attachment.download_url) {
      setUrl(`/api/file/download?bucket=${attachment.bucket_id}&path=${encodeURIComponent(attachment.file_path)}`);
      return;
    }

    // 如果没有配置，无法生成签名URL
    if (!tosConfig || !tosConfig.accessKeyId || !tosConfig.accessKeySecret) {
      setUrl(
        attachment.download_url ||
        `/api/file/download?bucket=${attachment.bucket_id}&path=${encodeURIComponent(attachment.file_path)}`
      );
      return;
    }

    // 获取签名URL
    setLoading(true);
    setError(null);

    getSignedUrl(
      attachment.bucket_id,
      attachment.file_path,
      expires
    )
      .then((result) => {
        setUrl(result.url);
      })
      .catch((err) => {
        setError(err);
        // 如果获取签名URL失败，回退到普通URL
        if (attachment.download_url) {
          setUrl(attachment.download_url);
        } else if (tosConfig) {
           setUrl(generateTOSUrl(tosConfig, attachment.file_path));
        } else {
          setUrl(`/api/file/download?bucket=${attachment.bucket_id}&path=${encodeURIComponent(attachment.file_path)}`);
        }
      })
      .finally(() => {
        setLoading(false);
      });
  }, [attachment, expires, refreshKey, tosConfig]);

  return { url, loading, error, refresh };
}

/**
 * 同步获取附件URL（用于非异步场景）
 * 返回一个可能不是签名URL的链接，但立即可用
 * 注意：同步版本不查询 TOS 配置，TOS 私桶请使用 useSignedUrl hook
 */
export function getAttachmentUrlSync(attachment: FileAttachment | null): string | null {
  if (!attachment) return null;

  if (attachment.download_url) {
    return attachment.download_url;
  }

  return `/api/file/download?bucket=${attachment.bucket_id}&path=${encodeURIComponent(attachment.file_path)}`;
}
