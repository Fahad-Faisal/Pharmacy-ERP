import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as crypto from 'crypto';
import * as fs from 'fs/promises';
import * as path from 'path';
import type { AppConfig } from '../../config/app.config';
import { ValidationDomainError } from '../../common/errors/domain.errors';
import type { IStorageProvider, SignedUrlResult, StoredObjectResult } from './storage.interface';

const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']);

@Injectable()
export class StorageService implements IStorageProvider {
  private readonly logger = new Logger(StorageService.name);
  private readonly cfg: AppConfig['storage'];

  constructor(private readonly configService: ConfigService) {
    const cfg = this.configService.get<AppConfig['storage']>('app.storage');
    if (!cfg) {
      throw new Error('Storage configuration missing');
    }
    this.cfg = cfg;
  }

  validateUploadFile(mimeType: string, buffer: Buffer): void {
    if (!ALLOWED_MIME_TYPES.has(mimeType)) {
      throw new ValidationDomainError(`Unsupported file MIME type: ${mimeType}`);
    }
    if (buffer.byteLength === 0 || buffer.byteLength > this.cfg.maxUploadBytes) {
      throw new ValidationDomainError(
        `File size must be between 1 byte and ${this.cfg.maxUploadBytes} bytes`,
      );
    }
    // Verify basic magic bytes
    const hex = buffer.subarray(0, 4).toString('hex').toLowerCase();
    const isPdf =
      mimeType === 'application/pdf' && buffer.subarray(0, 4).toString('ascii') === '%PDF';
    const isPng = mimeType === 'image/png' && hex === '89504e47';
    const isJpg = mimeType === 'image/jpeg' && hex.startsWith('ffd8ff');
    const isWebp = mimeType === 'image/webp' && buffer.subarray(0, 4).toString('ascii') === 'RIFF';
    if (!isPdf && !isPng && !isJpg && !isWebp) {
      throw new ValidationDomainError('File signature does not match declared MIME type');
    }
  }

  private sanitizeKey(key: string): string {
    const normalized = path.posix.normalize(key).replace(/^(\.\.[/\\])+/, '');
    if (normalized.includes('..') || path.isAbsolute(normalized)) {
      throw new ValidationDomainError('Invalid storage object key');
    }
    return normalized;
  }

  async putPrivateObject(params: {
    bucket: string;
    key: string;
    content: Buffer;
    mimeType: string;
  }): Promise<StoredObjectResult> {
    this.validateUploadFile(params.mimeType, params.content);
    const safeKey = this.sanitizeKey(params.key);
    const sha256 = crypto.createHash('sha256').update(params.content).digest('hex');

    if (
      this.cfg.provider === 'supabase' &&
      this.cfg.supabaseUrl &&
      this.cfg.supabaseServiceRoleKey
    ) {
      const uploadUrl = `${this.cfg.supabaseUrl}/storage/v1/object/${encodeURIComponent(
        params.bucket,
      )}/${safeKey}`;
      const res = await fetch(uploadUrl, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.cfg.supabaseServiceRoleKey}`,
          'Content-Type': params.mimeType,
          'x-upsert': 'false',
        },
        body: new Uint8Array(params.content),
      });
      if (!res.ok) {
        this.logger.error(`Supabase upload failed with status ${res.status}`);
        throw new Error(`Private object upload failed with status ${res.status}`);
      }
      return {
        bucket: params.bucket,
        key: safeKey,
        sizeBytes: params.content.byteLength,
        sha256,
        mimeType: params.mimeType,
      };
    }

    const baseDir = path.resolve(process.cwd(), this.cfg.localDir, params.bucket);
    const targetPath = path.resolve(baseDir, safeKey);
    if (!targetPath.startsWith(baseDir)) {
      throw new ValidationDomainError('Invalid local storage path traversal');
    }
    await fs.mkdir(path.dirname(targetPath), { recursive: true });
    await fs.writeFile(targetPath, params.content);

    return {
      bucket: params.bucket,
      key: safeKey,
      sizeBytes: params.content.byteLength,
      sha256,
      mimeType: params.mimeType,
    };
  }

  async createSignedReadUrl(params: {
    bucket: string;
    key: string;
    ttlSeconds?: number;
  }): Promise<SignedUrlResult> {
    const safeKey = this.sanitizeKey(params.key);
    const ttl = params.ttlSeconds ?? this.cfg.signedUrlTtlSeconds;
    const expiresAt = new Date(Date.now() + ttl * 1000);

    if (
      this.cfg.provider === 'supabase' &&
      this.cfg.supabaseUrl &&
      this.cfg.supabaseServiceRoleKey
    ) {
      const signEndpoint = `${this.cfg.supabaseUrl}/storage/v1/object/sign/${encodeURIComponent(
        params.bucket,
      )}/${safeKey}`;
      const res = await fetch(signEndpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.cfg.supabaseServiceRoleKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ expiresIn: ttl }),
      });
      if (!res.ok) {
        throw new Error(`Failed to create signed URL: status ${res.status}`);
      }
      const data = (await res.json()) as { signedURL?: string };
      return {
        url: `${this.cfg.supabaseUrl}/storage/v1${data.signedURL || ''}`,
        expiresAt: expiresAt.toISOString(),
      };
    }

    const expEpoch = Math.floor(expiresAt.getTime() / 1000);
    const sigSecret = process.env.SUPABASE_JWT_SECRET || 'caregrid-local-storage-signing';
    const sig = crypto
      .createHmac('sha256', sigSecret)
      .update(`${params.bucket}:${safeKey}:${expEpoch}`)
      .digest('hex');

    return {
      url: `/api/v1/storage/signed?bucket=${encodeURIComponent(params.bucket)}&key=${encodeURIComponent(
        safeKey,
      )}&exp=${expEpoch}&sig=${sig}`,
      expiresAt: expiresAt.toISOString(),
    };
  }
}
