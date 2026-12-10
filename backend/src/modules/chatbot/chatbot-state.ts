import type { Redis } from "ioredis";
import { env } from "../../config/env.js";
import { openWhatsAppProducerRedis, withQueueEnqueueTimeout } from "../whatsapp/whatsapp-redis.js";

/**
 * Small counter/flag store for chatbot usage, health and caps. Redis when
 * REDIS_URL is set (shared across instances); otherwise, or when Redis
 * errors, an in-process map so the chatbot keeps working.
 */
export type ChatbotStateStore = {
  incrBy(key: string, amount: number, ttlSeconds: number): Promise<number>;
  get(key: string): Promise<string | null>;
  getMany(keys: string[]): Promise<(string | null)[]>;
  set(key: string, value: string, ttlSeconds: number): Promise<void>;
  del(key: string): Promise<void>;
};

export function createMemoryStateStore(now: () => number = Date.now): ChatbotStateStore {
  const map = new Map<string, { value: string; expiresAt: number }>();
  const read = (key: string) => {
    const entry = map.get(key);
    if (!entry) return null;
    if (entry.expiresAt <= now()) {
      map.delete(key);
      return null;
    }
    return entry.value;
  };
  const sweep = () => {
    if (map.size < 10_000) return;
    for (const [key, entry] of map) if (entry.expiresAt <= now()) map.delete(key);
  };
  return {
    async incrBy(key, amount, ttlSeconds) {
      const current = Number(read(key) ?? 0);
      const next = current + amount;
      const existing = map.get(key);
      map.set(key, { value: String(next), expiresAt: existing && current ? existing.expiresAt : now() + ttlSeconds * 1000 });
      sweep();
      return next;
    },
    async get(key) {
      return read(key);
    },
    async getMany(keys) {
      return keys.map(read);
    },
    async set(key, value, ttlSeconds) {
      map.set(key, { value, expiresAt: now() + ttlSeconds * 1000 });
      sweep();
    },
    async del(key) {
      map.delete(key);
    },
  };
}

function createRedisStateStore(client: Redis, fallback: ChatbotStateStore): ChatbotStateStore {
  const guard = async <T>(op: () => Promise<T>, onFail: () => Promise<T>): Promise<T> => {
    try {
      return await withQueueEnqueueTimeout(op(), 500);
    } catch (error) {
      console.error(`[chatbot] redis_failed reason=${error instanceof Error ? error.message : "unknown"}`);
      return onFail();
    }
  };
  return {
    incrBy: (key, amount, ttlSeconds) =>
      guard(
        async () => {
          const value = await client.incrby(key, amount);
          if (value === amount) await client.expire(key, ttlSeconds);
          return value;
        },
        () => fallback.incrBy(key, amount, ttlSeconds),
      ),
    get: (key) => guard(() => client.get(key), () => fallback.get(key)),
    getMany: (keys) =>
      keys.length === 0 ? Promise.resolve([]) : guard(() => client.mget(...keys), () => fallback.getMany(keys)),
    set: (key, value, ttlSeconds) =>
      guard(
        async () => {
          await client.set(key, value, "EX", ttlSeconds);
        },
        () => fallback.set(key, value, ttlSeconds),
      ),
    del: (key) =>
      guard(
        async () => {
          await client.del(key);
        },
        () => fallback.del(key),
      ),
  };
}

let store: ChatbotStateStore | null = null;

export function chatbotStateStore(): ChatbotStateStore {
  if (store) return store;
  const memory = createMemoryStateStore();
  store = env.REDIS_URL.trim() ? createRedisStateStore(openWhatsAppProducerRedis(env.REDIS_URL), memory) : memory;
  return store;
}

/** Tests swap in a memory store. */
export function setChatbotStateStoreForTests(next: ChatbotStateStore | null): void {
  store = next;
}
