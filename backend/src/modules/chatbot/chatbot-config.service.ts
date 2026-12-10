import mongoose from "mongoose";
import { HTTP_STATUS } from "../../constants/http-status.js";
import { AppError } from "../../middleware/error.middleware.js";
import { ChatbotConfigModel, ChatbotProviderModel, type ChatbotRoutingMode } from "./chatbot.models.js";
import { findChatbotPreset, type ChatbotAuthHeader, type ChatbotProviderLimits } from "./chatbot-provider-presets.js";
import { decryptSecret, encryptSecret, maskSecret } from "./chatbot-secrets.js";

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

/** Provider as the chat runtime sees it: API key decrypted, never sent to clients. */
export type RuntimeProvider = {
  id: string;
  presetKey: string;
  label: string;
  enabled: boolean;
  baseUrl: string;
  model: string;
  authHeader: ChatbotAuthHeader;
  apiKey: string;
  apiKeyHint: string;
  requiresApiKey: boolean;
  priority: number;
  limits: ChatbotProviderLimits;
  mayTrainOnData: boolean;
  allowPersonalData: boolean;
  notes: string;
};

export const DEFAULT_CHATBOT_SETTINGS: ChatbotSettings = {
  enabled: false,
  routingMode: "auto",
  pinnedProviderId: "",
  pinnedFallback: true,
  quotaThreshold: 0.9,
  dailyCaps: { anonymous: 30, seeker: 60, employer: 60 },
  maxToolRounds: 4,
  requestTimeoutMs: 20_000,
  updatedAt: null,
};

const CACHE_MS = 30_000;
let cache: { at: number; settings: ChatbotSettings; providers: RuntimeProvider[] } | null = null;

export function clearChatbotConfigCache(): void {
  cache = null;
}

type ConfigRow = Partial<Omit<ChatbotSettings, "updatedAt">> & { updatedAt?: Date | null };

function toSettings(row: ConfigRow | null): ChatbotSettings {
  if (!row) return { ...DEFAULT_CHATBOT_SETTINGS };
  return {
    enabled: row.enabled ?? DEFAULT_CHATBOT_SETTINGS.enabled,
    routingMode: row.routingMode ?? DEFAULT_CHATBOT_SETTINGS.routingMode,
    pinnedProviderId: row.pinnedProviderId ?? "",
    pinnedFallback: row.pinnedFallback ?? true,
    quotaThreshold: row.quotaThreshold ?? DEFAULT_CHATBOT_SETTINGS.quotaThreshold,
    dailyCaps: {
      anonymous: row.dailyCaps?.anonymous ?? DEFAULT_CHATBOT_SETTINGS.dailyCaps.anonymous,
      seeker: row.dailyCaps?.seeker ?? DEFAULT_CHATBOT_SETTINGS.dailyCaps.seeker,
      employer: row.dailyCaps?.employer ?? DEFAULT_CHATBOT_SETTINGS.dailyCaps.employer,
    },
    maxToolRounds: row.maxToolRounds ?? DEFAULT_CHATBOT_SETTINGS.maxToolRounds,
    requestTimeoutMs: row.requestTimeoutMs ?? DEFAULT_CHATBOT_SETTINGS.requestTimeoutMs,
    updatedAt: row.updatedAt ? new Date(row.updatedAt).toISOString() : null,
  };
}

type ProviderRow = {
  _id: { toString(): string };
  presetKey: string;
  label: string;
  enabled: boolean;
  baseUrl: string;
  model: string;
  authHeader?: string | null;
  apiKeyEncrypted?: string | null;
  apiKeyHint?: string | null;
  priority: number;
  limits?: { rpm?: number | null; rpd?: number | null; tpd?: number | null } | null;
  mayTrainOnData?: boolean | null;
  allowPersonalData?: boolean | null;
  notes?: string | null;
};

function toRuntime(row: ProviderRow): RuntimeProvider {
  const preset = findChatbotPreset(row.presetKey);
  return {
    id: row._id.toString(),
    presetKey: row.presetKey,
    label: row.label,
    enabled: row.enabled,
    baseUrl: row.baseUrl,
    model: row.model,
    authHeader: row.authHeader === "api-subscription-key" ? "api-subscription-key" : "bearer",
    apiKey: decryptSecret(row.apiKeyEncrypted ?? ""),
    apiKeyHint: row.apiKeyHint ?? "",
    requiresApiKey: preset?.requiresApiKey ?? false,
    priority: row.priority,
    limits: { rpm: row.limits?.rpm ?? 0, rpd: row.limits?.rpd ?? 0, tpd: row.limits?.tpd ?? 0 },
    mayTrainOnData: row.mayTrainOnData ?? false,
    allowPersonalData: row.allowPersonalData ?? true,
    notes: row.notes ?? "",
  };
}

export async function loadChatbotConfig(options: { fresh?: boolean } = {}): Promise<{
  settings: ChatbotSettings;
  providers: RuntimeProvider[];
}> {
  if (!options.fresh && cache && Date.now() - cache.at < CACHE_MS) {
    return { settings: cache.settings, providers: cache.providers };
  }
  const [configRow, providerRows] = await Promise.all([
    ChatbotConfigModel.findOne({ key: "default" }).lean(),
    ChatbotProviderModel.find({}).sort({ priority: 1, createdAt: 1 }).lean(),
  ]);
  const settings = toSettings(configRow as ConfigRow | null);
  const providers = (providerRows as unknown as ProviderRow[]).map(toRuntime);
  cache = { at: Date.now(), settings, providers };
  return { settings, providers };
}

export type ChatbotSettingsUpdate = Partial<Omit<ChatbotSettings, "updatedAt" | "dailyCaps">> & {
  dailyCaps?: Partial<ChatbotSettings["dailyCaps"]>;
};

export async function updateChatbotSettings(update: ChatbotSettingsUpdate, actorId: string): Promise<ChatbotSettings> {
  const set: Record<string, unknown> = { updatedBy: actorId };
  for (const [key, value] of Object.entries(update)) {
    if (value === undefined) continue;
    if (key === "dailyCaps" && value && typeof value === "object") {
      for (const [audience, cap] of Object.entries(value)) {
        if (typeof cap === "number") set[`dailyCaps.${audience}`] = cap;
      }
    } else {
      set[key] = value;
    }
  }
  if (typeof update.pinnedProviderId === "string" && update.pinnedProviderId) {
    if (!mongoose.Types.ObjectId.isValid(update.pinnedProviderId) || !(await ChatbotProviderModel.exists({ _id: update.pinnedProviderId }))) {
      throw new AppError("Pinned provider not found.", HTTP_STATUS.BAD_REQUEST);
    }
  }
  const row = await ChatbotConfigModel.findOneAndUpdate(
    { key: "default" },
    { $set: set, $setOnInsert: { key: "default" } },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  ).lean();
  clearChatbotConfigCache();
  return toSettings(row as ConfigRow | null);
}

export type ProviderInput = {
  presetKey: string;
  label?: string;
  enabled?: boolean;
  baseUrl?: string;
  model?: string;
  apiKey?: string;
  priority?: number;
  limits?: Partial<ChatbotProviderLimits>;
  allowPersonalData?: boolean;
  mayTrainOnData?: boolean;
  notes?: string;
};

function assertHttpUrl(value: string): string {
  const trimmed = value.trim().replace(/\/+$/, "");
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new AppError("Base URL must be a valid http(s) URL.", HTTP_STATUS.BAD_REQUEST);
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new AppError("Base URL must be a valid http(s) URL.", HTTP_STATUS.BAD_REQUEST);
  }
  return trimmed;
}

export async function createChatbotProvider(input: ProviderInput, actorId: string): Promise<RuntimeProvider> {
  const preset = findChatbotPreset(input.presetKey);
  if (!preset) throw new AppError("Unknown provider type.", HTTP_STATUS.BAD_REQUEST);
  const baseUrl = assertHttpUrl(input.baseUrl ?? preset.baseUrl);
  const modelName = (input.model ?? preset.model).trim();
  if (!modelName) throw new AppError("Model is required.", HTTP_STATUS.BAD_REQUEST);
  const apiKey = input.apiKey?.trim() ?? "";
  const last = await ChatbotProviderModel.findOne({}).sort({ priority: -1 }).select("priority").lean();
  const mayTrainOnData = input.mayTrainOnData ?? preset.mayTrainOnData;
  const row = await ChatbotProviderModel.create({
    presetKey: preset.key,
    label: input.label?.trim() || preset.label,
    enabled: input.enabled ?? true,
    baseUrl,
    model: modelName,
    authHeader: preset.authHeader,
    apiKeyEncrypted: apiKey ? encryptSecret(apiKey) : "",
    apiKeyHint: apiKey ? maskSecret(apiKey) : "",
    priority: input.priority ?? ((last?.priority as number | undefined) ?? 0) + 10,
    limits: { ...preset.limits, ...input.limits },
    mayTrainOnData,
    allowPersonalData: input.allowPersonalData ?? !mayTrainOnData,
    notes: input.notes ?? "",
    updatedBy: actorId,
  });
  clearChatbotConfigCache();
  return toRuntime(row.toObject() as unknown as ProviderRow);
}

function assertProviderId(id: string): void {
  if (!mongoose.Types.ObjectId.isValid(id)) throw new AppError("Provider not found.", HTTP_STATUS.NOT_FOUND);
}

export async function updateChatbotProvider(
  id: string,
  input: Partial<Omit<ProviderInput, "presetKey">> & { clearApiKey?: boolean },
  actorId: string,
): Promise<RuntimeProvider> {
  assertProviderId(id);
  const set: Record<string, unknown> = { updatedBy: actorId };
  if (input.label !== undefined) set.label = input.label.trim();
  if (input.enabled !== undefined) set.enabled = input.enabled;
  if (input.baseUrl !== undefined) set.baseUrl = assertHttpUrl(input.baseUrl);
  if (input.model !== undefined) {
    if (!input.model.trim()) throw new AppError("Model is required.", HTTP_STATUS.BAD_REQUEST);
    set.model = input.model.trim();
  }
  if (input.priority !== undefined) set.priority = input.priority;
  if (input.allowPersonalData !== undefined) set.allowPersonalData = input.allowPersonalData;
  if (input.mayTrainOnData !== undefined) set.mayTrainOnData = input.mayTrainOnData;
  if (input.notes !== undefined) set.notes = input.notes;
  if (input.limits) {
    for (const [key, value] of Object.entries(input.limits)) {
      if (typeof value === "number") set[`limits.${key}`] = value;
    }
  }
  if (input.clearApiKey) {
    set.apiKeyEncrypted = "";
    set.apiKeyHint = "";
  } else if (input.apiKey?.trim()) {
    set.apiKeyEncrypted = encryptSecret(input.apiKey.trim());
    set.apiKeyHint = maskSecret(input.apiKey.trim());
  }
  const row = await ChatbotProviderModel.findByIdAndUpdate(id, { $set: set }, { new: true }).lean();
  if (!row) throw new AppError("Provider not found.", HTTP_STATUS.NOT_FOUND);
  clearChatbotConfigCache();
  return toRuntime(row as unknown as ProviderRow);
}

export async function deleteChatbotProvider(id: string): Promise<void> {
  assertProviderId(id);
  const result = await ChatbotProviderModel.deleteOne({ _id: id });
  if (result.deletedCount === 0) throw new AppError("Provider not found.", HTTP_STATUS.NOT_FOUND);
  await ChatbotConfigModel.updateOne({ key: "default", pinnedProviderId: id }, { $set: { pinnedProviderId: "" } });
  clearChatbotConfigCache();
}

/** Sets priority 10, 20, 30… in the given order; ids not listed keep their place after them. */
export async function reorderChatbotProviders(ids: string[], actorId: string): Promise<void> {
  ids.forEach(assertProviderId);
  const all = await ChatbotProviderModel.find({}).sort({ priority: 1, createdAt: 1 }).select("_id").lean();
  const rest = all.map((row) => row._id.toString()).filter((id) => !ids.includes(id));
  const ordered = [...ids, ...rest];
  await ChatbotProviderModel.bulkWrite(
    ordered.map((id, index) => ({
      updateOne: { filter: { _id: id }, update: { $set: { priority: (index + 1) * 10, updatedBy: actorId } } },
    })),
  );
  clearChatbotConfigCache();
}

export async function getChatbotProvider(id: string): Promise<RuntimeProvider> {
  assertProviderId(id);
  const row = await ChatbotProviderModel.findById(id).lean();
  if (!row) throw new AppError("Provider not found.", HTTP_STATUS.NOT_FOUND);
  return toRuntime(row as unknown as ProviderRow);
}
