import { apiClient } from "./api-client";

const BASE = "/operations/chatbot";

export type ChatbotRoutingMode = "auto" | "pinned" | "round_robin" | "least_used";

export type ChatbotLimits = { rpm: number; rpd: number; tpd: number };

export type ChatbotSettings = {
  enabled: boolean;
  routingMode: ChatbotRoutingMode;
  pinnedProviderId: string;
  pinnedFallback: boolean;
  quotaThreshold: number;
  dailyCaps: { anonymous: number; seeker: number; employer: number };
  maxToolRounds: number;
  requestTimeoutMs: number;
  updatedAt: string | null;
};

export type ChatbotProviderHealth = {
  state: "healthy" | "cooldown" | "invalid_key";
  until: number | null;
  lastError: string | null;
  consecutiveFailures: number;
};

export type ChatbotProviderUsage = {
  requestsToday: number;
  tokensToday: number;
  errorsToday: number;
  requestsThisMinute: number;
  avgLatencyMs: number | null;
};

export type ChatbotProvider = {
  id: string;
  presetKey: string;
  label: string;
  enabled: boolean;
  baseUrl: string;
  model: string;
  hasApiKey: boolean;
  apiKeyHint: string;
  requiresApiKey: boolean;
  priority: number;
  limits: ChatbotLimits;
  mayTrainOnData: boolean;
  allowPersonalData: boolean;
  notes: string;
  usage: ChatbotProviderUsage;
  quotaUsed: number;
  health: ChatbotProviderHealth;
};

export type ChatbotSkipReason = "disabled" | "no_api_key" | "invalid_key" | "cooldown" | "quota" | "personal_data";

export type ChatbotRoutingDecision = {
  order: string[];
  skipped: { id: string; reason: ChatbotSkipReason }[];
};

export type ChatbotOverview = {
  settings: ChatbotSettings;
  providers: ChatbotProvider[];
  routing: { visitors: ChatbotRoutingDecision; loggedIn: ChatbotRoutingDecision };
};

export type ChatbotPreset = {
  key: string;
  label: string;
  baseUrl: string;
  model: string;
  suggestedModels: string[];
  authHeader: string;
  limits: ChatbotLimits;
  mayTrainOnData: boolean;
  requiresApiKey: boolean;
  signupUrl: string;
  notes: string;
};

export type ChatbotProviderInput = {
  label?: string;
  enabled?: boolean;
  baseUrl?: string;
  model?: string;
  apiKey?: string;
  priority?: number;
  limits?: Partial<ChatbotLimits>;
  allowPersonalData?: boolean;
  mayTrainOnData?: boolean;
  notes?: string;
};

export type ChatbotTestResult = {
  ok: boolean;
  latencyMs: number | null;
  toolCalling: boolean;
  reply: string | null;
  error: string | null;
};

export type ChatbotUsageSeries = {
  id: string;
  label: string;
  days: { day: string; requests: number; tokens: number; errors: number }[];
};

export async function fetchChatbotOverview() {
  const response = await apiClient.get<{ data: ChatbotOverview }>(`${BASE}/overview`);
  return response.data.data;
}

export async function fetchChatbotPresets() {
  const response = await apiClient.get<{ data: { presets: ChatbotPreset[] } }>(`${BASE}/presets`);
  return response.data.data.presets;
}

export async function fetchChatbotUsage(days = 7) {
  const response = await apiClient.get<{ data: { series: ChatbotUsageSeries[] } }>(`${BASE}/usage`, {
    params: { days },
  });
  return response.data.data.series;
}

export async function updateChatbotSettings(input: Partial<Omit<ChatbotSettings, "updatedAt" | "dailyCaps">> & {
  dailyCaps?: Partial<ChatbotSettings["dailyCaps"]>;
}) {
  const response = await apiClient.put<{ data: { settings: ChatbotSettings } }>(`${BASE}/config`, input);
  return response.data.data.settings;
}

export async function createChatbotProvider(input: ChatbotProviderInput & { presetKey: string }) {
  const response = await apiClient.post<{ data: { id: string } }>(`${BASE}/providers`, input);
  return response.data.data;
}

export async function updateChatbotProvider(id: string, input: ChatbotProviderInput & { clearApiKey?: boolean }) {
  await apiClient.patch(`${BASE}/providers/${encodeURIComponent(id)}`, input);
}

export async function deleteChatbotProvider(id: string) {
  await apiClient.delete(`${BASE}/providers/${encodeURIComponent(id)}`);
}

export async function reorderChatbotProviders(ids: string[]) {
  await apiClient.put(`${BASE}/providers/order`, { ids });
}

export async function testChatbotProvider(id: string) {
  const response = await apiClient.post<{ data: ChatbotTestResult }>(
    `${BASE}/providers/${encodeURIComponent(id)}/test`,
  );
  return response.data.data;
}

export async function resetChatbotProviderHealth(id: string) {
  await apiClient.post(`${BASE}/providers/${encodeURIComponent(id)}/reset-health`);
}
