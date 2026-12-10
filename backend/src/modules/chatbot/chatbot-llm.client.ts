import type { ChatbotAuthHeader } from "./chatbot-provider-presets.js";

/** OpenAI chat-completions wire types (the subset the chatbot uses). */
export type LlmToolCall = { id: string; type: "function"; function: { name: string; arguments: string } };

export type LlmMessage =
  | { role: "system"; content: string }
  | { role: "user"; content: string }
  | { role: "assistant"; content: string | null; tool_calls?: LlmToolCall[] }
  | { role: "tool"; tool_call_id: string; content: string };

export type LlmToolSpec = {
  type: "function";
  function: { name: string; description: string; parameters: Record<string, unknown> };
};

export type LlmEndpoint = {
  baseUrl: string;
  model: string;
  apiKey: string;
  authHeader: ChatbotAuthHeader;
};

export type LlmResult = {
  message: { content: string | null; tool_calls: LlmToolCall[] };
  totalTokens: number;
  latencyMs: number;
};

export class LlmProviderError extends Error {
  constructor(
    message: string,
    /** HTTP status, or null for network errors / timeouts. */
    readonly status: number | null,
    readonly retryAfterMs: number | null,
  ) {
    super(message);
    this.name = "LlmProviderError";
  }
}

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

/** retry-after seconds or HTTP date; Groq/OpenRouter also send x-ratelimit-reset-* like "7.66s" or "2m59.56s". */
export function parseRetryAfter(headers: Headers, now: number = Date.now()): number | null {
  const raw = headers.get("retry-after");
  if (raw) {
    const seconds = Number(raw);
    if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
    const date = Date.parse(raw);
    if (Number.isFinite(date)) return Math.max(0, date - now);
  }
  const reset = headers.get("x-ratelimit-reset-requests") ?? headers.get("x-ratelimit-reset-tokens");
  if (reset) {
    const match = /^(?:(\d+)h)?(?:(\d+)m(?!s))?(?:([\d.]+)s)?(?:([\d.]+)ms)?$/.exec(reset.trim());
    if (match) {
      const [, h, m, s, ms] = match;
      const total = Number(h ?? 0) * 3600_000 + Number(m ?? 0) * 60_000 + Number(s ?? 0) * 1000 + Number(ms ?? 0);
      if (total > 0) return total;
    }
  }
  return null;
}

function chatUrl(baseUrl: string): string {
  const base = baseUrl.trim().replace(/\/+$/, "");
  return base.endsWith("/chat/completions") ? base : `${base}/chat/completions`;
}

function shortError(text: string): string {
  try {
    const parsed = JSON.parse(text) as { error?: { message?: string } | string; message?: string };
    const message = typeof parsed.error === "string" ? parsed.error : parsed.error?.message ?? parsed.message;
    if (message) return message.slice(0, 300);
  } catch {
    // not JSON
  }
  return text.replace(/\s+/g, " ").trim().slice(0, 300) || "empty response";
}

export async function chatCompletion(
  endpoint: LlmEndpoint,
  body: { messages: LlmMessage[]; tools?: LlmToolSpec[]; maxTokens?: number; temperature?: number },
  options: { timeoutMs: number; fetchImpl?: FetchLike } = { timeoutMs: 20_000 },
): Promise<LlmResult> {
  const fetchImpl = options.fetchImpl ?? ((url, init) => fetch(url, init));
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (endpoint.apiKey) {
    if (endpoint.authHeader === "api-subscription-key") headers["api-subscription-key"] = endpoint.apiKey;
    else headers.Authorization = `Bearer ${endpoint.apiKey}`;
  }
  const started = Date.now();
  let response: Response;
  try {
    response = await fetchImpl(chatUrl(endpoint.baseUrl), {
      method: "POST",
      headers,
      body: JSON.stringify({
        model: endpoint.model,
        messages: body.messages,
        ...(body.tools?.length ? { tools: body.tools, tool_choice: "auto" } : {}),
        temperature: body.temperature ?? 0.3,
        max_tokens: body.maxTokens ?? 700,
        stream: false,
      }),
      signal: AbortSignal.timeout(options.timeoutMs),
    });
  } catch (error) {
    const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
    throw new LlmProviderError(timedOut ? "Timed out" : `Network error: ${error instanceof Error ? error.message : "unknown"}`, null, null);
  }

  const text = await response.text();
  if (!response.ok) {
    throw new LlmProviderError(
      `HTTP ${response.status}: ${shortError(text)}`,
      response.status,
      response.status === 429 ? parseRetryAfter(response.headers) : null,
    );
  }

  let data: {
    choices?: { message?: { content?: string | null; tool_calls?: LlmToolCall[] } }[];
    usage?: { total_tokens?: number; prompt_tokens?: number; completion_tokens?: number };
    error?: unknown;
  };
  try {
    data = JSON.parse(text);
  } catch {
    throw new LlmProviderError("Invalid JSON from provider", 502, null);
  }
  const message = data.choices?.[0]?.message;
  if (!message) {
    // Some providers return 200 with an error body when rate limited.
    const errorText = shortError(text);
    const limited = /rate.?limit|quota|too many/i.test(errorText);
    throw new LlmProviderError(`No completion: ${errorText}`, limited ? 429 : 502, null);
  }
  const usage = data.usage ?? {};
  return {
    message: {
      content: typeof message.content === "string" ? message.content : null,
      tool_calls: Array.isArray(message.tool_calls)
        ? message.tool_calls
            .filter((call) => call?.function?.name)
            .map((call, index) => ({
              id: call.id || `call_${index}`,
              type: "function" as const,
              function: { name: call.function.name, arguments: call.function.arguments || "{}" },
            }))
        : [],
    },
    totalTokens: usage.total_tokens ?? (usage.prompt_tokens ?? 0) + (usage.completion_tokens ?? 0),
    latencyMs: Date.now() - started,
  };
}
