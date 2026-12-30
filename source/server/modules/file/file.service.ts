import { Inject, Injectable, Logger } from '@nestjs/common';
import { promises as fs } from 'node:fs';
import { basename, join, resolve, sep } from 'node:path';
import { createHmac, randomUUID } from 'node:crypto';
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { eq } from 'drizzle-orm';
import * as sqliteSchema from '@server/database/sqlite/business.schema';
import { tosConfig } from '@server/database/sqlite/business.schema';
import { LOCAL_DRIZZLE_DATABASE } from '@server/database/sqlite/tokens';
import { getLocalDataDirectory } from '@server/database/sqlite/sqlite.config';
import type { MigrateTOSConfigRequest, TOSConfig, TOSConfigDB, UpdateTOSConfigRequest } from '@shared/api.interface';

export interface IFileUpload {
  fieldname: string;
  originalname: string;
  encoding: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

type StoredTOSConfig = typeof tosConfig.$inferSelect;
type FileDatabase = BetterSQLite3Database<typeof sqliteSchema>;

@Injectable()
export class FileService {
  private readonly logger = new Logger(FileService.name);
  private readonly uploadDir = resolve(getLocalDataDirectory(), 'uploads');
  private readonly legacyUploadDir = resolve(process.cwd(), 'uploads');
  private readonly baseUrl = '/api/file';

  constructor(@Inject(LOCAL_DRIZZLE_DATABASE) private readonly db: FileDatabase) {}

  async generateSignedUrl(bucket: string, objectKey: string, expires = 3600, config: TOSConfig): Promise<string> {
    if (!config?.accessKeyId || !config.accessKeySecret) throw new Error('TOS配置不完整，缺少AccessKey信息');
    const protocol = 'https';
    const host = config.customDomain
      ? config.customDomain.replace(/^https?:\/\//, '').replace(/\/$/, '')
      : (() => {
          const endpoint = (config.endpoint || '').replace(/^https?:\/\//, '').replace(/\/$/, '');
          return endpoint.includes(bucket) ? endpoint : `${bucket}.${endpoint}`;
        })();
    const resource = `/${bucket}/${objectKey}`;
    const expireTime = Math.floor(Date.now() / 1000) + expires;
    const stringToSign = `GET\n\n\n${expireTime}\n${resource}`;
    const signature = createHmac('sha1', config.accessKeySecret).update(stringToSign).digest('base64');
    return `${protocol}://${host}/${objectKey}?AccessKeyId=${encodeURIComponent(config.accessKeyId)}&Expires=${expireTime}&Signature=${encodeURIComponent(signature)}`;
  }

  async saveFile(file: IFileUpload): Promise<string> {
    await fs.mkdir(this.uploadDir, { recursive: true });
    const originalName = basename(file.originalname).replace(/[<>:"|?*#%\u0000-\u001f\\/]/g, '_');
    const filename = `${randomUUID()}-${originalName || 'upload.bin'}`;
    await fs.writeFile(join(this.uploadDir, filename), file.buffer, { flag: 'wx' });
    this.logger.log(`File saved: ${filename}`);
    return `${this.baseUrl}/${encodeURIComponent(filename)}`;
  }

  async saveFiles(files: IFileUpload[]): Promise<string[]> {
    return Promise.all(files.map((file) => this.saveFile(file)));
  }

  async getFilePath(filename: string): Promise<string | null> {
    let decoded: string;
    try { decoded = decodeURIComponent(filename); } catch { return null; }
    if (!decoded || decoded === '.' || decoded === '..' || basename(decoded) !== decoded || /[\\/\u0000-\u001f]/.test(decoded)) return null;
    const roots = this.legacyUploadDir === this.uploadDir ? [this.uploadDir] : [this.uploadDir, this.legacyUploadDir];
    for (const root of roots) {
      const filepath = resolve(root, decoded);
      if (!filepath.startsWith(`${root}${sep}`)) continue;
      try {
        const stat = await fs.stat(filepath);
        if (stat.isFile()) return filepath;
      } catch { /* check the legacy directory before returning missing */ }
    }
    return null;
  }

  async getTOSConfig(userId: string): Promise<TOSConfigDB | null> {
    const [config] = this.db.select().from(tosConfig).where(eq(tosConfig.userId, userId)).limit(1).all();
    return config ? this.toTOSConfig(config) : null;
  }

  async saveTOSConfig(userId: string, data: UpdateTOSConfigRequest): Promise<TOSConfigDB> {
    const record = this.db.transaction((tx) => {
      const [existing] = tx.select().from(tosConfig).where(eq(tosConfig.userId, userId)).limit(1).all();
      const now = new Date().toISOString();
      if (existing) {
        const [updated] = tx.update(tosConfig).set({
          userId,
          ...(data.enabled !== undefined ? { enabled: data.enabled } : {}),
          ...(data.endpoint !== undefined ? { endpoint: data.endpoint } : {}),
          ...(data.region !== undefined ? { region: data.region } : {}),
          ...(data.bucketName !== undefined ? { bucketName: data.bucketName } : {}),
          ...(data.customDomain !== undefined ? { customDomain: data.customDomain } : {}),
          ...(data.accessKeyId !== undefined ? { accessKeyId: data.accessKeyId } : {}),
          ...(data.accessKeySecret !== undefined ? { accessKeySecret: data.accessKeySecret } : {}),
          updatedAt: now,
        }).where(eq(tosConfig.id, existing.id)).returning().all();
        return updated;
      }
      const [created] = tx.insert(tosConfig).values({
        userId, enabled: data.enabled ?? false, endpoint: data.endpoint ?? '', region: data.region ?? 'cn-beijing',
        bucketName: data.bucketName ?? '', customDomain: data.customDomain ?? '', accessKeyId: data.accessKeyId ?? '',
        accessKeySecret: data.accessKeySecret ?? '', createdAt: now, updatedAt: now,
      }).returning().all();
      return created;
    }, { behavior: 'immediate' });
    return this.toTOSConfig(record);
  }

  async migrateTOSConfig(userId: string, data: MigrateTOSConfigRequest): Promise<TOSConfigDB> {
    return this.saveTOSConfig(userId, {
      enabled: data.enabled, endpoint: data.endpoint, region: data.region, bucketName: data.bucketName,
      customDomain: data.customDomain, accessKeyId: data.accessKeyId, accessKeySecret: data.accessKeySecret,
    });
  }

  private toTOSConfig(config: StoredTOSConfig): TOSConfigDB {
    return {
      id: config.id, enabled: config.enabled ?? false, endpoint: config.endpoint || '', region: config.region || 'cn-beijing',
      bucketName: config.bucketName || '', customDomain: config.customDomain || '', accessKeyId: config.accessKeyId || '',
      accessKeySecret: config.accessKeySecret || '', createdAt: config.createdAt, updatedAt: config.updatedAt,
    };
  }
}
