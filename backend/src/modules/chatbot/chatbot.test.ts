import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { AppError } from "../../middleware/error.middleware.js";
import type { McpPublicDeps } from "../mcp/mcp-public.server.js";
import type { McpSeekerDeps } from "../mcp/mcp-seeker.tools.js";
import { DEFAULT_CHATBOT_SETTINGS, type ChatbotSettings, type RuntimeProvider } from "./chatbot-config.service.js";
import { chatCompletion, LlmProviderError, parseRetryAfter, type LlmResult } from "./chatbot-llm.client.js";
import { routeProviders, type RoutableProvider } from "./chatbot-router.js";
import { decryptSecret, encryptSecret, maskSecret } from "./chatbot-secrets.js";
import { createMemoryStateStore } from "./chatbot-state.js";
import { buildChatbotTools, toToolParameters } from "./chatbot-tools.js";
import { createUsageTracker, type ProviderHealth, type ProviderUsage } from "./chatbot-usage.js";
import { createChatbotService, type ChatbotServiceDeps } from "./chatbot.service.js";
import { z } from "zod";

const SITE = "https://aslijobs.test";

function provider(id: string, overrides: Partial<RuntimeProvider> = {}): RuntimeProvider {
  return {
    id,
    presetKey: "groq",
    label: id,
    enabled: true,
    baseUrl: "https://llm.test/v1",
    model: "m",
    authHeader: "bearer",
    apiKey: "key",
    apiKeyHint: "",
    requiresApiKey: true,
    priority: 10,
    limits: { rpm: 0, rpd: 0, tpd: 0 },
    mayTrainOnData: false,
    allowPersonalData: true,
    notes: "",
    ...overrides,
  };
}

const idleUsage: ProviderUsage = { requestsToday: 0, tokensToday: 0, errorsToday: 0, requestsThisMinute: 0, avgLatencyMs: null };
const healthy: ProviderHealth = { state: "healthy", until: null, lastError: null, consecutiveFailures: 0 };

function routable(p: RuntimeProvider): RoutableProvider {
  return { ...p, hasApiKey: !!p.apiKey };
}

describe("chatbot router", () => {
  const settings = { routingMode: "auto" as const, pinnedProviderId: "", pinnedFallback: true, quotaThreshold: 0.9 };

  it("orders by priority and skips unavailable providers with reasons", () => {
    const providers = [
      provider("a", { priority: 30 }),
      provider("b", { priority: 10 }),
      provider("off", { enabled: false }),
      provider("nokey", { apiKey: "" }),
      provider("cool"),
      provider("bad"),
      provider("full", { limits: { rpm: 0, rpd: 100, tpd: 0 } }),
      provider("trains", { allowPersonalData: false }),
    ].map(routable);
    const usage = new Map(providers.map((p) => [p.id, idleUsage]));
    usage.set("full", { ...idleUsage, requestsToday: 95 });
    const health = new Map<string, ProviderHealth>([
      ["cool", { ...healthy, state: "cooldown", until: Date.now() + 60_000 }],
      ["bad", { ...healthy, state: "invalid_key" }],
    ]);
    const visitors = routeProviders({ providers, settings, usage, health, carriesPersonalData: false, roundRobinCounter: 0 });
    assert.deepEqual(visitors.order, ["b", "trains", "a"]);
    assert.deepEqual(
      Object.fromEntries(visitors.skipped.map((s) => [s.id, s.reason])),
      { off: "disabled", nokey: "no_api_key", cool: "cooldown", bad: "invalid_key", full: "quota" },
    );
    const loggedIn = routeProviders({ providers, settings, usage, health, carriesPersonalData: true, roundRobinCounter: 0 });
    assert.deepEqual(loggedIn.order, ["b", "a"]);
    assert.ok(loggedIn.skipped.some((s) => s.id === "trains" && s.reason === "personal_data"));
  });

  it("supports pinned, round robin and least used modes", () => {
    const providers = [provider("a", { priority: 1 }), provider("b", { priority: 2 }), provider("c", { priority: 3 })].map(routable);
    const usage = new Map(providers.map((p) => [p.id, idleUsage]));
    const health = new Map<string, ProviderHealth>();
    const base = { providers, usage, health, carriesPersonalData: false };

    assert.deepEqual(routeProviders({ ...base, settings: { ...settings, routingMode: "pinned", pinnedProviderId: "c" }, roundRobinCounter: 0 }).order, ["c", "a", "b"]);
    assert.deepEqual(
      routeProviders({ ...base, settings: { ...settings, routingMode: "pinned", pinnedProviderId: "c", pinnedFallback: false }, roundRobinCounter: 0 }).order,
      ["c"],
    );
    assert.deepEqual(routeProviders({ ...base, settings: { ...settings, routingMode: "round_robin" }, roundRobinCounter: 4 }).order, ["b", "c", "a"]);

    const limited = [
      provider("a", { priority: 1, limits: { rpm: 0, rpd: 100, tpd: 0 } }),
      provider("b", { priority: 2, limits: { rpm: 0, rpd: 100, tpd: 0 } }),
    ].map(routable);
    const used = new Map([
      ["a", { ...idleUsage, requestsToday: 60 }],
      ["b", { ...idleUsage, requestsToday: 10 }],
    ]);
    assert.deepEqual(
      routeProviders({ providers: limited, usage: used, health, carriesPersonalData: false, settings: { ...settings, routingMode: "least_used" }, roundRobinCounter: 0 }).order,
      ["b", "a"],
    );
  });
});

describe("chatbot usage and health", () => {
  it("cools down on 429 with retry-after, marks 401 invalid, backs off on 5xx, ignores 400", async () => {
    let now = 1_000_000;
    const tracker = createUsageTracker(createMemoryStateStore(() => now), () => now);
    let h = await tracker.recordFailure("p", { status: 429, retryAfterMs: 30_000, message: "slow down" });
    assert.equal(h.state, "cooldown");
    assert.equal(h.until, now + 30_000);
    now += 31_000;
    assert.equal((await tracker.health("p")).state, "healthy");

    h = await tracker.recordFailure("p", { status: 500, retryAfterMs: null, message: "boom" });
    assert.equal(h.state, "cooldown");
    assert.equal(h.until, now + 60_000, "second consecutive failure doubles the 30s base");

    await tracker.recordSuccess("p", 120, 400);
    assert.equal((await tracker.health("p")).consecutiveFailures, 0);

    h = await tracker.recordFailure("p", { status: 400, retryAfterMs: null, message: "bad request" });
    assert.equal(h.state, "healthy");

    h = await tracker.recordFailure("p", { status: 401, retryAfterMs: null, message: "bad key" });
    assert.equal(h.state, "invalid_key");
    await tracker.resetHealth("p");
    assert.equal((await tracker.health("p")).state, "healthy");

    await tracker.recordAttempt("p");
    const usage = await tracker.usage("p");
    assert.equal(usage.requestsToday, 1);
    assert.equal(usage.tokensToday, 120);
    assert.equal(usage.errorsToday, 4);
    const history = await tracker.history("p", 7);
    assert.equal(history.length, 7);
    assert.equal(history[6]!.requests, 1);
  });
});

describe("chatbot secrets", () => {
  it("round-trips and masks keys", () => {
    const secret = "x".repeat(40);
    const stored = encryptSecret("gsk_abcdefghijkl1234", secret);
    assert.ok(!stored.includes("gsk_"));
    assert.equal(decryptSecret(stored, secret), "gsk_abcdefghijkl1234");
    assert.equal(decryptSecret(stored, "y".repeat(40)), "", "wrong key decrypts to empty, not garbage");
    assert.equal(maskSecret("gsk_abcdefghijkl1234"), "gsk_…1234");
  });
});

describe("chatbot llm client", () => {
  it("parses retry hints", () => {
    assert.equal(parseRetryAfter(new Headers({ "retry-after": "12" })), 12_000);
    assert.equal(parseRetryAfter(new Headers({ "x-ratelimit-reset-requests": "2m59.5s" })), 179_500);
    assert.equal(parseRetryAfter(new Headers({ "x-ratelimit-reset-tokens": "250ms" })), 250);
    assert.equal(parseRetryAfter(new Headers()), null);
  });

  it("maps HTTP errors and sends the right auth header", async () => {
    let seenHeaders: Record<string, string> = {};
    const fetchImpl = async (_url: string, init: RequestInit) => {
      seenHeaders = init.headers as Record<string, string>;
      return new Response(JSON.stringify({ error: { message: "rate limited" } }), { status: 429, headers: { "retry-after": "5" } });
    };
    await assert.rejects(
      chatCompletion({ baseUrl: "https://x/v1", model: "m", apiKey: "k", authHeader: "api-subscription-key" }, { messages: [] }, { timeoutMs: 1000, fetchImpl }),
      (error: unknown) => error instanceof LlmProviderError && error.status === 429 && error.retryAfterMs === 5_000,
    );
    assert.equal(seenHeaders["api-subscription-key"], "k");
    assert.equal(seenHeaders.Authorization, undefined);
  });

  it("parses tool calls", async () => {
    const fetchImpl = async () =>
      new Response(
        JSON.stringify({
          choices: [{ message: { content: null, tool_calls: [{ id: "c1", type: "function", function: { name: "search_jobs", arguments: "{\"city\":\"Pune\"}" } }] } }],
          usage: { prompt_tokens: 10, completion_tokens: 5 },
        }),
        { status: 200 },
      );
    const result = await chatCompletion({ baseUrl: "https://x/v1/", model: "m", apiKey: "k", authHeader: "bearer" }, { messages: [] }, { timeoutMs: 1000, fetchImpl });
    assert.equal(result.message.tool_calls[0]!.function.name, "search_jobs");
    assert.equal(result.totalTokens, 15);
  });
});

/* ------------------------------------------------------------------ */

const sampleJob = {
  jobId: "AJ-2026-000001",
  jobTitle: "Delivery Driver",
  companyName: "Quick Co",
  city: "pune",
  cityName: "Pune",
  state: "maharashtra",
  stateName: "Maharashtra",
  jobType: "full-time",
  workMode: "field",
  fixedSalary: 18000,
  salaryPeriod: "per-month",
  description: "<p>Drive</p>",
};

function publicDeps(): McpPublicDeps {
  return {
    frontendUrl: SITE,
    listJobs: async () => ({ jobs: [sampleJob], pagination: { page: 1, limit: 10, total: 1, totalPages: 1 } }),
    getJob: async () => ({ job: sampleJob }),
    similarJobs: async () => ({ jobs: [] }),
    locationCounts: async () => ({ states: [], cities: [] }),
    askKnowledge: async () => ({ text: "Register with WhatsApp.", sourceUrl: `${SITE}/faqs`, sourceTitle: "FAQs", confidence: "high" }),
  };
}

const appliedCalls: string[] = [];
const seekerDeps: McpSeekerDeps = {
  applyToJob: async (_id, jobId) => {
    appliedCalls.push(jobId);
    return { application: { status: "submitted" } };
  },
  listApplications: async () => ({ applications: [], pagination: {} }),
  saveJob: async () => ({}),
  removeSavedJob: async () => ({ removed: true }),
  listSavedJobs: async () => ({ jobs: [], pagination: {} }),
  getProfile: async () => ({ fullName: "Ravi Kumar" }),
};

describe("chatbot tools", () => {
  it("gives each audience only its tools", () => {
    const base = { frontendUrl: SITE, publicDeps: publicDeps(), seeker: null, employer: null };
    const anon = buildChatbotTools(base).map((t) => t.name);
    assert.deepEqual(anon, ["search_jobs", "get_job", "similar_jobs", "list_job_locations", "ask_aslijobs"]);
    const seeker = buildChatbotTools({ ...base, seeker: { deps: seekerDeps, frontendUrl: SITE, jobSeekerId: "s1" } });
    assert.ok(seeker.some((t) => t.name === "apply_to_job" && t.needsConfirmation && t.personal));
    assert.ok(!seeker.some((t) => t.name === "my_jobs"));
    const employer = buildChatbotTools({
      ...base,
      employer: { deps: { listJobs: async () => ({ jobs: [], pagination: {}, counts: {} }), stats: async () => ({ stats: {}, recentJobs: [] }) }, frontendUrl: SITE, employerId: "e1" },
    });
    assert.ok(employer.some((t) => t.name === "my_job_stats"));
    assert.ok(!employer.some((t) => t.name === "my_profile"));
  });

  it("emits provider-safe JSON schema", () => {
    const params = toToolParameters({ city: z.string().optional(), page: z.number().int().optional() });
    assert.equal(params.type, "object");
    assert.equal(params.$schema, undefined);
    assert.equal(params.additionalProperties, undefined);
    assert.deepEqual(Object.keys(params.properties as object), ["city", "page"]);
    assert.deepEqual(toToolParameters({}).properties, {});
  });
});

describe("chatbot service", () => {
  type Script = (provider: RuntimeProvider, call: number) => Promise<LlmResult>;

  function setup(options: { providers: RuntimeProvider[]; settings?: Partial<ChatbotSettings>; script: Script }) {
    const store = createMemoryStateStore();
    const calls: { provider: string; toolNames: string[] }[] = [];
    let call = 0;
    const deps: ChatbotServiceDeps = {
      loadConfig: async () => ({ settings: { ...DEFAULT_CHATBOT_SETTINGS, enabled: true, ...options.settings }, providers: options.providers }),
      store,
      usage: createUsageTracker(store),
      llm: async (endpoint, body) => {
        const p = endpoint as RuntimeProvider;
        calls.push({ provider: p.id, toolNames: (body.tools ?? []).map((t) => t.function.name) });
        return options.script(p, call++);
      },
      now: Date.now,
    };
    return { service: createChatbotService(deps), calls, usage: deps.usage };
  }

  const text = (content: string): LlmResult => ({ message: { content, tool_calls: [] }, totalTokens: 10, latencyMs: 5 });
  const toolCall = (name: string, args: object): LlmResult => ({
    message: { content: null, tool_calls: [{ id: `c_${name}`, type: "function", function: { name, arguments: JSON.stringify(args) } }] },
    totalTokens: 10,
    latencyMs: 5,
  });

  const anonRequest = { messages: [{ role: "user" as const, content: "driver jobs in Pune" }], language: "en" as const, clientIp: "1.2.3.4", tools: { frontendUrl: SITE, publicDeps: publicDeps(), seeker: null, employer: null } };

  it("runs tools and returns job cards", async () => {
    const { service } = setup({
      providers: [provider("a")],
      script: async (_p, n) => (n === 0 ? toolCall("search_jobs", { query: "driver", city: "Pune" }) : text("Found 1 job.")),
    });
    const reply = await service.chat(anonRequest);
    assert.equal(reply.reply, "Found 1 job.");
    assert.equal(reply.jobs[0]!.jobId, "AJ-2026-000001");
    assert.match(reply.jobs[0]!.url, /^https:\/\/aslijobs\.test\/.*AJ-2026-000001/i);
    assert.equal(reply.degraded, false);
  });

  it("fails over to the next provider and remembers the cooldown", async () => {
    const { service, calls, usage } = setup({
      providers: [provider("a", { priority: 1 }), provider("b", { priority: 2 })],
      script: async (p) => {
        if (p.id === "a") throw new LlmProviderError("HTTP 429", 429, 60_000);
        return text("hello from b");
      },
    });
    const reply = await service.chat(anonRequest);
    assert.equal(reply.reply, "hello from b");
    assert.deepEqual(calls.map((c) => c.provider), ["a", "b"]);
    assert.equal((await usage.health("a")).state, "cooldown");
    await service.chat(anonRequest);
    assert.deepEqual(calls.map((c) => c.provider), ["a", "b", "b"], "a is skipped while cooling down");
  });

  it("never applies from the model: returns a pending action instead", async () => {
    appliedCalls.length = 0;
    const { service } = setup({
      providers: [provider("a")],
      script: async (_p, n) => (n === 0 ? toolCall("apply_to_job", { jobId: "aj-2026-000001" }) : text("Tap Confirm to apply.")),
    });
    const reply = await service.chat({
      ...anonRequest,
      messages: [{ role: "user", content: "apply to AJ-2026-000001" }],
      tools: { ...anonRequest.tools, seeker: { deps: seekerDeps, frontendUrl: SITE, jobSeekerId: "s1" } },
    });
    assert.deepEqual(appliedCalls, []);
    assert.equal(reply.pendingAction?.type, "apply_to_job");
    assert.equal(reply.pendingAction?.jobId, "AJ-2026-000001");
    assert.equal(reply.pendingAction?.title, "Delivery Driver");
  });

  it("keeps logged-in data away from providers that may train on it", async () => {
    const { service, calls } = setup({
      providers: [provider("trains", { allowPersonalData: false })],
      script: async () => text("ok"),
    });
    await service.chat({ ...anonRequest, tools: { ...anonRequest.tools, seeker: { deps: seekerDeps, frontendUrl: SITE, jobSeekerId: "s1" } } });
    assert.equal(calls.length, 1);
    assert.ok(!calls[0]!.toolNames.includes("my_profile"), "falls back to public tools only");
  });

  it("answers from help pages when every provider fails", async () => {
    const { service } = setup({
      providers: [provider("a")],
      script: async () => {
        throw new LlmProviderError("HTTP 503", 503, null);
      },
    });
    const reply = await service.chat(anonRequest);
    assert.equal(reply.degraded, true);
    assert.equal(reply.reply, "Register with WhatsApp.");
  });

  it("enforces the daily cap and the off switch", async () => {
    const { service } = setup({ providers: [provider("a")], settings: { dailyCaps: { anonymous: 1, seeker: 1, employer: 1 } }, script: async () => text("hi") });
    await service.chat(anonRequest);
    await assert.rejects(service.chat(anonRequest), (error: unknown) => error instanceof AppError && error.statusCode === 429);

    const off = setup({ providers: [provider("a")], settings: { enabled: false }, script: async () => text("hi") });
    await assert.rejects(off.service.chat(anonRequest), (error: unknown) => error instanceof AppError && error.statusCode === 503);
  });

  it("stops after max tool rounds with a tool-free final call", async () => {
    const { service, calls } = setup({
      providers: [provider("a")],
      settings: { maxToolRounds: 2 },
      script: async (_p, n) => (n < 2 ? toolCall("list_job_locations", {}) : text("done")),
    });
    const reply = await service.chat(anonRequest);
    assert.equal(reply.reply, "done");
    assert.equal(calls.length, 3);
    assert.deepEqual(calls[2]!.toolNames, []);
  });
});
