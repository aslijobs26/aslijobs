import type { ChatbotStateStore } from "./chatbot-state.js";

/**
 * Per-provider usage counters (UTC day / minute buckets) and health
 * (circuit breaker). Pure over a ChatbotStateStore so tests use memory.
 */

const DAY_TTL = 8 * 24 * 3600; // keep 7 days for the dashboard chart
const MINUTE_TTL = 120;

export type ProviderUsage = {
  requestsToday: number;
  tokensToday: number;
  errorsToday: number;
  requestsThisMinute: number;
  avgLatencyMs: number | null;
};

export type ProviderHealthState = "healthy" | "cooldown" | "invalid_key";

export type ProviderHealth = {
  state: ProviderHealthState;
  /** Epoch ms when a cooldown ends. */
  until: number | null;
  lastError: string | null;
  consecutiveFailures: number;
};

export function dayStamp(at: number): string {
  return new Date(at).toISOString().slice(0, 10).replace(/-/g, "");
}

function minuteStamp(at: number): string {
  return new Date(at).toISOString().slice(0, 16).replace(/[-:T]/g, "");
}

const k = {
  req: (id: string, day: string) => `cb:u:${id}:${day}:req`,
  tok: (id: string, day: string) => `cb:u:${id}:${day}:tok`,
  err: (id: string, day: string) => `cb:u:${id}:${day}:err`,
  rpm: (id: string, minute: string) => `cb:u:${id}:m:${minute}`,
  latency: (id: string) => `cb:lat:${id}`,
  health: (id: string) => `cb:h:${id}`,
  rr: () => "cb:rr",
};

export function createUsageTracker(store: ChatbotStateStore, now: () => number = Date.now) {
  return {
    /** Counted before the call so concurrent requests see the minute budget shrink. */
    async recordAttempt(providerId: string): Promise<void> {
      const at = now();
      await Promise.all([
        store.incrBy(k.req(providerId, dayStamp(at)), 1, DAY_TTL),
        store.incrBy(k.rpm(providerId, minuteStamp(at)), 1, MINUTE_TTL),
      ]);
    },

    async recordSuccess(providerId: string, tokens: number, latencyMs: number): Promise<void> {
      const at = now();
      if (tokens > 0) await store.incrBy(k.tok(providerId, dayStamp(at)), Math.round(tokens), DAY_TTL);
      const previous = Number(await store.get(k.latency(providerId)));
      const avg = Number.isFinite(previous) && previous > 0 ? previous * 0.8 + latencyMs * 0.2 : latencyMs;
      await store.set(k.latency(providerId), String(Math.round(avg)), DAY_TTL);
      await store.del(k.health(providerId));
    },

    /**
     * 429 → cooldown for retry-after (default 60s). 401/403 → invalid_key
     * until an admin fixes or resets it. 5xx / timeout / network → exponential
     * cooldown 30s … 10min. 400-class request errors are not the provider's
     * fault and do not trip the breaker.
     */
    async recordFailure(
      providerId: string,
      failure: { status: number | null; retryAfterMs: number | null; message: string },
    ): Promise<ProviderHealth> {
      const at = now();
      await store.incrBy(k.err(providerId, dayStamp(at)), 1, DAY_TTL);
      const current = await this.health(providerId);
      const failures = current.consecutiveFailures + 1;
      let next: ProviderHealth;
      if (failure.status === 401 || failure.status === 403) {
        next = { state: "invalid_key", until: null, lastError: failure.message, consecutiveFailures: failures };
      } else if (failure.status === 429) {
        const wait = Math.min(Math.max(failure.retryAfterMs ?? 60_000, 5_000), 24 * 3600_000);
        next = { state: "cooldown", until: at + wait, lastError: failure.message, consecutiveFailures: failures };
      } else if (failure.status !== null && failure.status >= 400 && failure.status < 500) {
        return { ...current, lastError: failure.message };
      } else {
        const wait = Math.min(30_000 * 2 ** (failures - 1), 600_000);
        next = { state: "cooldown", until: at + wait, lastError: failure.message, consecutiveFailures: failures };
      }
      const ttl = next.state === "invalid_key" ? 30 * 24 * 3600 : Math.ceil(((next.until ?? at) - at) / 1000) + 3600;
      await store.set(k.health(providerId), JSON.stringify(next), ttl);
      return next;
    },

    async resetHealth(providerId: string): Promise<void> {
      await store.del(k.health(providerId));
    },

    async health(providerId: string): Promise<ProviderHealth> {
      const raw = await store.get(k.health(providerId));
      const healthy: ProviderHealth = { state: "healthy", until: null, lastError: null, consecutiveFailures: 0 };
      if (!raw) return healthy;
      try {
        const parsed = JSON.parse(raw) as ProviderHealth;
        // An expired cooldown is healthy again, but keeps its failure count
        // so a provider that keeps failing backs off further each time.
        if (parsed.state === "cooldown" && (parsed.until ?? 0) <= now()) {
          return { ...parsed, state: "healthy", until: null };
        }
        return parsed;
      } catch {
        return healthy;
      }
    },

    async usage(providerId: string): Promise<ProviderUsage> {
      const at = now();
      const day = dayStamp(at);
      const [req, tok, err, rpm, lat] = await store.getMany([
        k.req(providerId, day),
        k.tok(providerId, day),
        k.err(providerId, day),
        k.rpm(providerId, minuteStamp(at)),
        k.latency(providerId),
      ]);
      return {
        requestsToday: Number(req ?? 0),
        tokensToday: Number(tok ?? 0),
        errorsToday: Number(err ?? 0),
        requestsThisMinute: Number(rpm ?? 0),
        avgLatencyMs: lat ? Number(lat) : null,
      };
    },

    async history(providerId: string, days: number): Promise<{ day: string; requests: number; tokens: number; errors: number }[]> {
      const at = now();
      const stamps = Array.from({ length: days }, (_, index) => dayStamp(at - (days - 1 - index) * 86_400_000));
      const values = await store.getMany(
        stamps.flatMap((day) => [k.req(providerId, day), k.tok(providerId, day), k.err(providerId, day)]),
      );
      return stamps.map((day, index) => ({
        day: `${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6, 8)}`,
        requests: Number(values[index * 3] ?? 0),
        tokens: Number(values[index * 3 + 1] ?? 0),
        errors: Number(values[index * 3 + 2] ?? 0),
      }));
    },

    async nextRoundRobin(): Promise<number> {
      return store.incrBy(k.rr(), 1, DAY_TTL);
    },
  };
}

export type UsageTracker = ReturnType<typeof createUsageTracker>;
