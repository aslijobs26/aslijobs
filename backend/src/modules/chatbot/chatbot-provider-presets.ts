/**
 * Built-in free LLM providers. Every one speaks the OpenAI chat-completions
 * protocol with tool calling, so one client serves them all. Admins add a
 * provider from a preset in the dashboard (URL, model and free-tier limits are
 * prefilled and editable) or use `custom` for any OpenAI-compatible endpoint.
 *
 * Free-tier limits change often; these are conservative starting points and
 * the dashboard shows live usage against whatever the admin sets.
 */

export type ChatbotAuthHeader = "bearer" | "api-subscription-key";

export type ChatbotProviderLimits = {
  /** Requests per minute; 0 = no limit. */
  rpm: number;
  /** Requests per day; 0 = no limit. */
  rpd: number;
  /** Tokens per day; 0 = no limit. */
  tpd: number;
};

export type ChatbotProviderPreset = {
  key: string;
  label: string;
  baseUrl: string;
  model: string;
  /** Other good models for this provider, offered as suggestions. */
  suggestedModels: string[];
  authHeader: ChatbotAuthHeader;
  limits: ChatbotProviderLimits;
  /** True when the provider may use free-tier prompts to train models. */
  mayTrainOnData: boolean;
  requiresApiKey: boolean;
  signupUrl: string;
  notes: string;
};

export const CHATBOT_PROVIDER_PRESETS: readonly ChatbotProviderPreset[] = [
  {
    key: "groq",
    label: "Groq",
    baseUrl: "https://api.groq.com/openai/v1",
    model: "llama-3.3-70b-versatile",
    suggestedModels: ["llama-3.3-70b-versatile", "openai/gpt-oss-120b", "qwen/qwen3-32b", "llama-3.1-8b-instant"],
    authHeader: "bearer",
    limits: { rpm: 30, rpd: 1_000, tpd: 100_000 },
    mayTrainOnData: false,
    requiresApiKey: true,
    signupUrl: "https://console.groq.com/keys",
    notes: "Very fast. Free tier, no card needed.",
  },
  {
    key: "cerebras",
    label: "Cerebras",
    baseUrl: "https://api.cerebras.ai/v1",
    model: "llama-3.3-70b",
    suggestedModels: ["llama-3.3-70b", "gpt-oss-120b", "qwen-3-32b", "llama3.1-8b"],
    authHeader: "bearer",
    limits: { rpm: 30, rpd: 14_400, tpd: 1_000_000 },
    mayTrainOnData: false,
    requiresApiKey: true,
    signupUrl: "https://cloud.cerebras.ai",
    notes: "Generous daily token allowance on the free tier.",
  },
  {
    key: "gemini",
    label: "Google Gemini (AI Studio)",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    model: "gemini-2.5-flash",
    suggestedModels: ["gemini-2.5-flash", "gemini-2.5-flash-lite", "gemini-2.0-flash"],
    authHeader: "bearer",
    limits: { rpm: 10, rpd: 250, tpd: 0 },
    mayTrainOnData: true,
    requiresApiKey: true,
    signupUrl: "https://aistudio.google.com/apikey",
    notes: "Strong in Indian languages. Free-tier prompts may be used by Google to improve products.",
  },
  {
    key: "openrouter",
    label: "OpenRouter (free models)",
    baseUrl: "https://openrouter.ai/api/v1",
    model: "meta-llama/llama-3.3-70b-instruct:free",
    suggestedModels: [
      "meta-llama/llama-3.3-70b-instruct:free",
      "deepseek/deepseek-chat-v3-0324:free",
      "qwen/qwen3-235b-a22b:free",
      "mistralai/mistral-small-3.2-24b-instruct:free",
    ],
    authHeader: "bearer",
    limits: { rpm: 20, rpd: 50, tpd: 0 },
    mayTrainOnData: true,
    requiresApiKey: true,
    signupUrl: "https://openrouter.ai/keys",
    notes: "Use model ids ending in :free. Some free model hosts log prompts.",
  },
  {
    key: "mistral",
    label: "Mistral (Experiment tier)",
    baseUrl: "https://api.mistral.ai/v1",
    model: "mistral-small-latest",
    suggestedModels: ["mistral-small-latest", "mistral-medium-latest", "open-mistral-nemo"],
    authHeader: "bearer",
    limits: { rpm: 60, rpd: 0, tpd: 0 },
    mayTrainOnData: true,
    requiresApiKey: true,
    signupUrl: "https://console.mistral.ai/api-keys",
    notes: "Free Experiment plan needs phone verification. Prompts may be used for training.",
  },
  {
    key: "github",
    label: "GitHub Models",
    baseUrl: "https://models.github.ai/inference",
    model: "openai/gpt-4.1-mini",
    suggestedModels: ["openai/gpt-4.1-mini", "openai/gpt-4.1", "meta/Llama-3.3-70B-Instruct"],
    authHeader: "bearer",
    limits: { rpm: 15, rpd: 150, tpd: 0 },
    mayTrainOnData: false,
    requiresApiKey: true,
    signupUrl: "https://github.com/settings/personal-access-tokens",
    notes: "Use a GitHub token with the models:read permission.",
  },
  {
    key: "cloudflare",
    label: "Cloudflare Workers AI",
    baseUrl: "https://api.cloudflare.com/client/v4/accounts/YOUR_ACCOUNT_ID/ai/v1",
    model: "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
    suggestedModels: ["@cf/meta/llama-3.3-70b-instruct-fp8-fast", "@cf/qwen/qwen3-30b-a3b-fp8", "@cf/meta/llama-4-scout-17b-16e-instruct"],
    authHeader: "bearer",
    limits: { rpm: 0, rpd: 0, tpd: 0 },
    mayTrainOnData: false,
    requiresApiKey: true,
    signupUrl: "https://dash.cloudflare.com/profile/api-tokens",
    notes: "Replace YOUR_ACCOUNT_ID in the URL. Free plan: 10,000 neurons per day.",
  },
  {
    key: "huggingface",
    label: "Hugging Face Inference",
    baseUrl: "https://router.huggingface.co/v1",
    model: "meta-llama/Llama-3.3-70B-Instruct",
    suggestedModels: ["meta-llama/Llama-3.3-70B-Instruct", "Qwen/Qwen3-32B", "openai/gpt-oss-120b"],
    authHeader: "bearer",
    limits: { rpm: 0, rpd: 0, tpd: 0 },
    mayTrainOnData: false,
    requiresApiKey: true,
    signupUrl: "https://huggingface.co/settings/tokens",
    notes: "Small monthly free credit shared across providers.",
  },
  {
    key: "sarvam",
    label: "Sarvam AI",
    baseUrl: "https://api.sarvam.ai/v1",
    model: "sarvam-m",
    suggestedModels: ["sarvam-m", "sarvam-105b"],
    authHeader: "api-subscription-key",
    limits: { rpm: 60, rpd: 0, tpd: 0 },
    mayTrainOnData: false,
    requiresApiKey: true,
    signupUrl: "https://dashboard.sarvam.ai",
    notes: "Indian-language models. Same key as SARVAM_API_KEY works.",
  },
  {
    key: "ollama",
    label: "Ollama (self-hosted)",
    baseUrl: "http://localhost:11434/v1",
    model: "llama3.1:8b",
    suggestedModels: ["llama3.1:8b", "qwen2.5:7b", "qwen3:8b"],
    authHeader: "bearer",
    limits: { rpm: 0, rpd: 0, tpd: 0 },
    mayTrainOnData: false,
    requiresApiKey: false,
    signupUrl: "https://ollama.com/download",
    notes: "Runs on your own server; no API key. Pick a model that supports tool calling.",
  },
  {
    key: "custom",
    label: "Custom (OpenAI-compatible)",
    baseUrl: "",
    model: "",
    suggestedModels: [],
    authHeader: "bearer",
    limits: { rpm: 0, rpd: 0, tpd: 0 },
    mayTrainOnData: true,
    requiresApiKey: false,
    signupUrl: "",
    notes: "Any endpoint that serves POST {baseUrl}/chat/completions with tool calling.",
  },
];

export function findChatbotPreset(key: string): ChatbotProviderPreset | undefined {
  return CHATBOT_PROVIDER_PRESETS.find((preset) => preset.key === key);
}
