import { Injectable, Inject } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { ApiError } from '../common/api-error.js';
import { RedisService } from './redis.service.js';

/** Festes Zeitfenster je Schlüssel in Redis (AUTH-009). */
@Injectable()
export class RateLimitService {
  constructor(@Inject(RedisService) private readonly redis: RedisService) {}

  async hit(bucket: string, subject: string, limit: number, windowSeconds: number): Promise<void> {
    const hashed = createHash('sha256').update(subject).digest('hex').slice(0, 32);
    const key = `rl:${bucket}:${hashed}`;
    const results = await this.redis.client.multi().incr(key).expire(key, windowSeconds, 'NX').ttl(key).exec();
    const count = Number(results?.[0]?.[1] ?? 0);
    const ttl = Number(results?.[2]?.[1] ?? windowSeconds);
    if (count > limit) {
      throw new ApiError(429, 'RATE_LIMITED', undefined, { 'Retry-After': String(Math.max(ttl, 1)) });
    }
  }
}
