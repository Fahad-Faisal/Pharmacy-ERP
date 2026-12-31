import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';
import type { AppConfig } from '../../config/app.config';
import type { ICacheProvider } from './cache.interface';

interface MemoryEntry {
  value: string;
  expiresAt: number;
}

@Injectable()
export class CacheService implements ICacheProvider, OnModuleDestroy {
  private readonly logger = new Logger(CacheService.name);
  private readonly redis: Redis | null = null;
  private readonly memory = new Map<string, MemoryEntry>();
  private readonly keyPrefix: string;
  private readonly defaultTtl: number;

  constructor(private readonly configService: ConfigService) {
    const cfg = this.configService.get<AppConfig['redis']>('app.redis');
    this.keyPrefix = cfg?.keyPrefix || 'caregrid:';
    this.defaultTtl = cfg?.defaultTtlSeconds || 300;

    if (cfg?.enabled && cfg.url) {
      this.redis = new Redis(cfg.url, {
        maxRetriesPerRequest: 2,
        enableOfflineQueue: false,
        lazyConnect: true,
      });
      this.redis.on('error', (err) => {
        this.logger.warn(`Redis error (falling back safely): ${err.message}`);
      });
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.redis) {
      await this.redis.quit().catch(() => undefined);
    }
  }

  private fullKey(key: string): string {
    return `${this.keyPrefix}${key}`;
  }

  async get<T>(key: string): Promise<T | null> {
    const k = this.fullKey(key);
    if (this.redis && this.redis.status === 'ready') {
      try {
        const raw = await this.redis.get(k);
        return raw ? (JSON.parse(raw) as T) : null;
      } catch {
        return null;
      }
    }
    const entry = this.memory.get(k);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      this.memory.delete(k);
      return null;
    }
    return JSON.parse(entry.value) as T;
  }

  async set<T>(key: string, value: T, ttlSeconds = this.defaultTtl): Promise<void> {
    const k = this.fullKey(key);
    const serialized = JSON.stringify(value);
    if (this.redis && this.redis.status === 'ready') {
      try {
        await this.redis.set(k, serialized, 'EX', ttlSeconds);
        return;
      } catch {
        // Cache is never authoritative; ignore write failure
      }
    }
    this.memory.set(k, {
      value: serialized,
      expiresAt: Date.now() + ttlSeconds * 1000,
    });
  }

  async del(key: string): Promise<void> {
    const k = this.fullKey(key);
    this.memory.delete(k);
    if (this.redis && this.redis.status === 'ready') {
      await this.redis.del(k).catch(() => undefined);
    }
  }

  async delByPrefix(prefix: string): Promise<void> {
    const fullPrefix = this.fullKey(prefix);
    for (const k of this.memory.keys()) {
      if (k.startsWith(fullPrefix)) {
        this.memory.delete(k);
      }
    }
    if (this.redis && this.redis.status === 'ready') {
      try {
        const keys = await this.redis.keys(`${fullPrefix}*`);
        if (keys.length > 0) {
          await this.redis.del(...keys);
        }
      } catch {
        // Ignore non-authoritative cache invalidation errors
      }
    }
  }

  async ping(): Promise<boolean> {
    if (!this.redis) return true;
    try {
      const res = await this.redis.ping();
      return res === 'PONG';
    } catch {
      return false;
    }
  }
}
