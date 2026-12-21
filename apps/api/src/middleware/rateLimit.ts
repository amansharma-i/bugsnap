import { FastifyReply, FastifyRequest } from 'fastify';
import { Errors } from '@bugsnap/shared';
import { config } from '../config.js';

interface Bucket {
  timestamps: number[];
}

const stores = new Map<string, Map<string, Bucket>>();

function getStore(bucketName: string): Map<string, Bucket> {
  let store = stores.get(bucketName);
  if (!store) {
    store = new Map();
    stores.set(bucketName, store);
  }
  return store;
}

export function createRateLimiter(bucketName: string, maxRequests: number, windowMs = config.rateLimitWindowMs) {
  return async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
    if (config.isTest) return; // Disabled in automated tests unless explicitly tested
    const store = getStore(bucketName);
    const key =
      (request.headers['x-bugsnap-key'] as string | undefined)?.slice(0, 15) ||
      request.authUser?.id ||
      request.ip ||
      'anon';
    const now = Date.now();
    const cutoff = now - windowMs;

    let bucket = store.get(key);
    if (!bucket) {
      bucket = { timestamps: [] };
      store.set(key, bucket);
    }

    bucket.timestamps = bucket.timestamps.filter((ts) => ts > cutoff);

    // Prevent unbounded map growth
    if (store.size > 10_000) {
      for (const [k, v] of store) {
        if (v.timestamps.every((ts) => ts <= cutoff)) store.delete(k);
      }
    }

    const remaining = Math.max(0, maxRequests - bucket.timestamps.length);
    reply.header('X-RateLimit-Limit', String(maxRequests));
    reply.header('X-RateLimit-Remaining', String(remaining));

    if (bucket.timestamps.length >= maxRequests) {
      reply.header('Retry-After', String(Math.ceil(windowMs / 1000)));
      throw Errors.rateLimited();
    }

    bucket.timestamps.push(now);
  };
}
