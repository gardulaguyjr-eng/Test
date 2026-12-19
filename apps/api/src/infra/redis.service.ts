import { Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { Redis } from 'ioredis';
import type { AppConfig } from '../config.js';

@Injectable()
export class RedisService implements OnModuleInit, OnModuleDestroy {
  readonly client: Redis;

  constructor(private readonly config: AppConfig) {
    this.client = new Redis({
      host: config.REDIS_HOST,
      port: config.REDIS_PORT,
      password: config.REDIS_PASSWORD,
      keyPrefix: config.REDIS_KEY_PREFIX,
      maxRetriesPerRequest: 2,
      enableOfflineQueue: false,
      lazyConnect: true,
    });
    this.client.on('error', () => undefined); // Zustand über /health/ready sichtbar
  }

  /** Verbindung beim Start herstellen; ohne Redis startet die API nicht (Rate Limiting ist Pflicht, AUTH-009). */
  async onModuleInit(): Promise<void> {
    if (this.client.status === 'wait') await this.client.connect();
  }

  connectionOptions() {
    return { host: this.config.REDIS_HOST, port: this.config.REDIS_PORT, password: this.config.REDIS_PASSWORD };
  }

  /** Setzt einen Schlüssel nur, wenn er neu ist (Einmalverwendung von Tokens). */
  async claimOnce(key: string, ttlSeconds: number): Promise<boolean> {
    const res = await this.client.set(`once:${key}`, '1', 'EX', ttlSeconds, 'NX');
    return res === 'OK';
  }

  async onModuleDestroy(): Promise<void> {
    this.client.disconnect();
  }
}
