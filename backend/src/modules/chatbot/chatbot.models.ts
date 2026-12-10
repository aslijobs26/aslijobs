import { Schema, model, type InferSchemaType } from "mongoose";

export const CHATBOT_ROUTING_MODES = ["auto", "pinned", "round_robin", "least_used"] as const;
export type ChatbotRoutingMode = (typeof CHATBOT_ROUTING_MODES)[number];

export const CHATBOT_AUDIENCES = ["anonymous", "seeker", "employer"] as const;
export type ChatbotAudience = (typeof CHATBOT_AUDIENCES)[number];

/** Single settings document (key "default"), edited from the dashboard. */
const configSchema = new Schema(
  {
    key: { type: String, required: true, unique: true, default: "default" },
    enabled: { type: Boolean, required: true, default: false },
    routingMode: { type: String, enum: CHATBOT_ROUTING_MODES, required: true, default: "auto" },
    pinnedProviderId: { type: String, required: false, default: "" },
    /** Pinned mode: fall back to the other providers when the pinned one is unavailable. */
    pinnedFallback: { type: Boolean, required: true, default: true },
    /** Skip a provider once it has used this share of any quota (0.5–1). */
    quotaThreshold: { type: Number, required: true, default: 0.9 },
    dailyCaps: {
      anonymous: { type: Number, required: true, default: 30 },
      seeker: { type: Number, required: true, default: 60 },
      employer: { type: Number, required: true, default: 60 },
    },
    maxToolRounds: { type: Number, required: true, default: 4 },
    requestTimeoutMs: { type: Number, required: true, default: 20_000 },
    updatedBy: { type: String, required: false, default: "" },
  },
  { timestamps: true, collection: "chatbot_config" },
);

const providerSchema = new Schema(
  {
    presetKey: { type: String, required: true, trim: true },
    label: { type: String, required: true, trim: true },
    enabled: { type: Boolean, required: true, default: true },
    baseUrl: { type: String, required: true, trim: true },
    model: { type: String, required: true, trim: true },
    authHeader: { type: String, enum: ["bearer", "api-subscription-key"], required: true, default: "bearer" },
    apiKeyEncrypted: { type: String, required: false, default: "" },
    apiKeyHint: { type: String, required: false, default: "" },
    /** Lower runs first in auto mode. */
    priority: { type: Number, required: true, default: 100 },
    limits: {
      rpm: { type: Number, required: true, default: 0 },
      rpd: { type: Number, required: true, default: 0 },
      tpd: { type: Number, required: true, default: 0 },
    },
    mayTrainOnData: { type: Boolean, required: true, default: false },
    /** Logged-in users' tool results (profile, applications, employer stats) may be sent here. */
    allowPersonalData: { type: Boolean, required: true, default: true },
    notes: { type: String, required: false, default: "" },
    updatedBy: { type: String, required: false, default: "" },
  },
  { timestamps: true, collection: "chatbot_providers" },
);

export type ChatbotConfigDoc = InferSchemaType<typeof configSchema>;
export type ChatbotProviderDoc = InferSchemaType<typeof providerSchema> & { _id: { toString(): string } };

export const ChatbotConfigModel = model("ChatbotConfig", configSchema);
export const ChatbotProviderModel = model("ChatbotProvider", providerSchema);
