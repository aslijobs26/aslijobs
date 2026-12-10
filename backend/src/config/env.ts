import { config } from "dotenv";
import { z } from "zod";
import { normalizeOrigin } from "../utils/cors-origins.js";

/**
 * Environment loading policy:
 * - Local development: load backend/.env and prefer it over stale shell injects.
 * - Render / production: platform environment variables are authoritative.
 *   Never let a committed or accidentally-copied `.env` override MONGO_URI.
 */
const isPlatformProductionRuntime =
  process.env.RENDER === "true" || process.env.NODE_ENV === "production";

if (!isPlatformProductionRuntime) {
  config({ override: true });
}

const envSchema = z.object({
  PORT: z.coerce.number().default(5000),
  NODE_ENV: z
    .enum(["development", "production", "test"])
    .default("development"),
  MONGO_URI: z.string().optional(),
  JWT_ACCESS_SECRET: z
    .string()
    .min(16)
    .default("aslijobs-dev-access-secret-change-me"),
  JWT_REFRESH_SECRET: z
    .string()
    .min(16)
    .default("aslijobs-dev-refresh-secret-change-me"),
  // Short-lived access token; clients renew via /auth/.../refresh.
  JWT_ACCESS_EXPIRES_IN: z.string().default("15m"),
  JWT_REFRESH_EXPIRES_IN: z.string().default("30d"),
  /** Post-OTP registration continuation (preferences → complete). */
  JOB_SEEKER_REGISTRATION_TOKEN_EXPIRES_IN: z.string().default("30m"),
  /**
   * Public API base used in export resume links (no trailing slash).
   * Example: http://localhost:5000/api/v1
   */
  PUBLIC_API_URL: z
    .string()
    .url()
    .default("http://localhost:5000/api/v1")
    .transform((value) => value.replace(/\/+$/, "")),
  RESUME_ACCESS_SECRET: z
    .string()
    .min(16)
    .default("aslijobs-dev-resume-access-secret-change-me"),
  RESUME_ACCESS_EXPIRES_IN: z.string().default("24h"),
  FRONTEND_URL: z
    .string()
    .url()
    .default("http://localhost:3000")
    .transform(normalizeOrigin),
  ADMIN_URL: z
    .string()
    .url()
    .default("http://localhost:5173")
    .transform(normalizeOrigin),
  /**
   * Optional comma-separated extra browser origins allowed by CORS
   * (e.g. preview deployments). Trailing slashes are stripped.
   */
  CORS_ALLOWED_ORIGINS: z.string().optional().default(""),
  /** Resend API key for transactional email (team invitations). */
  RESEND_API_KEY: z.string().optional().default(""),
  /**
   * Transactional From address. Must use a domain verified in Resend.
   * Example: AsliJobs <noreply@aslijobs.com>
   * Never use Resend testing addresses for production delivery.
   */
  EMAIL_FROM: z.string().optional().default(""),
  OTP_PROVIDER: z.enum(["console", "whatsapp"]).default("whatsapp"),
  WHATSAPP_API_VERSION: z.string().trim().default("v21.0"),
  WHATSAPP_OTP_TEMPLATE_NAME: z.string().trim().optional().default(""),
  WHATSAPP_TEMPLATE_LANGUAGE: z.string().trim().default("en"),
  WHATSAPP_BUSINESS_ACCOUNT_ID: z.string().trim().optional().default(""),
  OTP_EXPIRY_MINUTES: z.coerce.number().int().min(1).max(30).default(5),
  OTP_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(20).default(5),
  OTP_RESEND_COOLDOWN_SECONDS: z.coerce
    .number()
    .int()
    .min(10)
    .max(600)
    .default(60),
  /**
   * Temporary auth testing only. Must be the string "true" to enable.
   * Missing / any other value → disabled (safe default).
   */
  OTP_TEST_MODE: z.preprocess((value) => {
    if (typeof value === "boolean") {
      return value;
    }
    return String(value ?? "")
      .trim()
      .toLowerCase() === "true";
  }, z.boolean()),
  /**
   * Fixed OTP accepted for any phone when OTP_TEST_MODE is enabled.
   * Must match OTP_LENGTH. Never enabled in production. Never expose to clients.
   */
  OTP_TEST_CODE: z.preprocess((value) => {
    if (typeof value !== "string" && typeof value !== "number") {
      return "";
    }
    return String(value).trim().replace(/^["']|["']$/g, "");
  }, z.string()),
  STORAGE_PROVIDER: z.enum(["local", "cloudinary"]).default("local"),
  UPLOAD_DIR: z.string().default("uploads"),
  CLOUDINARY_CLOUD_NAME: z.string().optional(),
  CLOUDINARY_API_KEY: z.string().optional(),
  CLOUDINARY_API_SECRET: z.string().optional(),
  CLOUDINARY_ROOT_FOLDER: z.string().default("aslijobs"),
  WHATSAPP_ACCESS_TOKEN: z.string().optional().default(""),
  WHATSAPP_PHONE_NUMBER_ID: z.string().optional().default(""),
  WHATSAPP_VERIFY_TOKEN: z.string().optional().default(""),
  META_APP_ID: z.string().optional().default(""),
  META_APP_SECRET: z.string().optional().default(""),
  /**
   * Local tooling only: allow POST /whatsapp/webhook without HMAC when
   * META_APP_SECRET is empty. Ignored on production / Render (signatures always required).
   */
  WHATSAPP_ALLOW_UNSIGNED_WEBHOOKS: z.preprocess((value) => {
    if (typeof value === "boolean") return value;
    return String(value ?? "")
      .trim()
      .toLowerCase() === "true";
  }, z.boolean()),
  /** Sarvam AI key for WhatsApp speech-to-text and intent understanding. */
  SARVAM_API_KEY: z.string().optional().default(""),
  /**
   * Minutes before the same visitor (guest or job seeker) can count
   * another view on the same job. Default: 30.
   */
  JOB_VIEW_COOLDOWN_MINUTES: z.coerce.number().int().min(1).default(30),
  /**
   * Minutes to wait after employer OTP verification before sending a
   * WhatsApp profile-completion reminder. Read from env so local testing
   * can use 1 without changing code. Production should set 30.
   */
  EMPLOYER_PROFILE_COMPLETION_REMINDER_DELAY_MINUTES: z.coerce
    .number()
    .int()
    .min(1)
    .max(24 * 60)
    .default(30),
  /**
   * Minutes after a verified job seeker still has an incomplete profile
   * before sending jobseeker_profile_completion. The reminder reads this
   * value. 30 waits 30 minutes.
   */
  JOBSEEKER_PROFILE_COMPLETION_REMINDER_DELAY_MINUTES: z.coerce
    .number()
    .int()
    .min(1)
    .max(24 * 60)
    .default(30),
  /**
   * Local-only minutes after the latest incomplete job draft save before
   * sending job_post_incomplete_. Production ignores this value and always
   * waits 30 minutes. Keep a short value here only for local testing.
   */
  JOB_POST_INCOMPLETE_REMINDER_DELAY_MINUTES: z.coerce
    .number()
    .int()
    .min(1)
    .max(24 * 60)
    .default(30),
  /**
   * Inbox retention for unread notifications (days from createdAt).
   * Expired rows are hidden from inbox/unread APIs; conversation history is preserved.
   */
  NOTIFICATION_UNREAD_RETENTION_DAYS: z.coerce.number().int().min(1).default(90),
  /**
   * Inbox retention for read notifications (days from readAt).
   * Recalculated when a notification is marked read.
   */
  NOTIFICATION_READ_RETENTION_DAYS: z.coerce.number().int().min(1).default(30),
  /** Max documents removed per cleanup batch (hard delete of eligible rows). */
  NOTIFICATION_BATCH_DELETE_LIMIT: z.coerce
    .number()
    .int()
    .min(1)
    .max(10_000)
    .default(1000),
  /** How often the retention cleanup job runs (milliseconds). Default: 1 hour. */
  NOTIFICATION_CLEANUP_INTERVAL_MS: z.coerce
    .number()
    .int()
    .min(60_000)
    .default(3_600_000),
  /**
   * Optional Redis URL for the job-translation queue and translation cache.
   * When empty, translations still queue in MongoDB and the API never waits
   * on the translation provider.
   */
  REDIS_URL: z.string().optional().default(""),
  /** Comma-separated job content languages. Unknown codes are ignored. */
  JOB_TRANSLATION_LANGUAGES: z.string().default("en,hi,te,ta,kn,ml"),
  JOB_TRANSLATION_CACHE_TTL_SECONDS: z.coerce
    .number()
    .int()
    .min(60)
    .max(60 * 60 * 24 * 30)
    .default(86_400),
  JOB_TRANSLATION_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(8).default(3),
  JOB_TRANSLATION_WORKER_CONCURRENCY: z.coerce
    .number()
    .int()
    .min(1)
    .max(8)
    .default(1),
  /** Parallel WhatsApp AI jobs when REDIS_URL is set. */
  WHATSAPP_INBOUND_CONCURRENCY: z.coerce.number().int().min(1).max(20).default(4),
  /**
   * When true, admin/CLI knowledge refresh may HTTP-fetch allowlisted FRONTEND_URL
   * public docs. Default false — bundled official corpus is always used.
   */
  WEBSITE_KNOWLEDGE_CRAWL_ENABLED: z.preprocess((value) => {
    if (typeof value === "boolean") return value;
    return String(value ?? "")
      .trim()
      .toLowerCase() === "true";
  }, z.boolean()),
  /** Automatic scheduled sync (BullMQ + interval). Default off for local/dev. */
  WEBSITE_KNOWLEDGE_AUTO_SYNC_ENABLED: z.preprocess((value) => {
    if (typeof value === "boolean") return value;
    return String(value ?? "")
      .trim()
      .toLowerCase() === "true";
  }, z.boolean()),
  WEBSITE_KNOWLEDGE_SYNC_AT_STARTUP: z.preprocess((value) => {
    if (typeof value === "boolean") return value;
    return String(value ?? "")
      .trim()
      .toLowerCase() === "true";
  }, z.boolean()),
  WEBSITE_KNOWLEDGE_SYNC_INTERVAL_MS: z.coerce
    .number()
    .int()
    .min(60_000)
    .max(86_400_000)
    .default(6 * 60 * 60_000),
  WEBSITE_KNOWLEDGE_FETCH_TIMEOUT_MS: z.coerce
    .number()
    .int()
    .min(2_000)
    .max(30_000)
    .default(8_000),
  WEBSITE_KNOWLEDGE_MAX_PAGES: z.coerce.number().int().min(1).max(80).default(40),
  WEBSITE_KNOWLEDGE_MAX_RESPONSE_BYTES: z.coerce
    .number()
    .int()
    .min(50_000)
    .max(5_000_000)
    .default(1_500_000),
  WEBSITE_KNOWLEDGE_CRAWL_CONCURRENCY: z.coerce.number().int().min(1).max(8).default(2),
  WEBSITE_KNOWLEDGE_MAX_CRAWL_DURATION_MS: z.coerce
    .number()
    .int()
    .min(10_000)
    .max(600_000)
    .default(120_000),
  WEBSITE_KNOWLEDGE_SYNC_MAX_RETRIES: z.coerce.number().int().min(0).max(5).default(2),
  /** Dense hybrid retrieval (hash embeddings by default). Off by default. */
  WEBSITE_KNOWLEDGE_SEMANTIC_ENABLED: z.preprocess((value) => {
    if (typeof value === "boolean") return value;
    return String(value ?? "")
      .trim()
      .toLowerCase() === "true";
  }, z.boolean()),
  WEBSITE_KNOWLEDGE_EMBEDDING_PROVIDER: z.string().trim().default("hash"),
  /** Logical model id recorded on chunks (hash or Xenova model id). */
  WEBSITE_KNOWLEDGE_EMBEDDING_MODEL: z
    .string()
    .trim()
    .default("aslijobs-hash-v1"),
  WEBSITE_KNOWLEDGE_EMBEDDING_BATCH_SIZE: z.coerce.number().int().min(1).max(64).default(16),
  WEBSITE_KNOWLEDGE_RETRIEVAL_LIMIT: z.coerce.number().int().min(1).max(20).default(5),
  WEBSITE_KNOWLEDGE_MIN_CONFIDENCE: z
    .enum(["high", "low", "none"])
    .default("low"),
  /** Optional Playwright fallback for thin Next.js shells. Default off. */
  WEBSITE_KNOWLEDGE_BROWSER_FALLBACK_ENABLED: z.preprocess((value) => {
    if (typeof value === "boolean") return value;
    return String(value ?? "")
      .trim()
      .toLowerCase() === "true";
  }, z.boolean()),
  /**
   * Admin-only Meta WhatsApp E2E for knowledge diagnostics.
   * Default false. Never auto-sends. Requires allowlisted recipients + confirm.
   */
  WHATSAPP_E2E_ENABLED: z.preprocess((value) => {
    if (typeof value === "boolean") return value;
    return String(value ?? "")
      .trim()
      .toLowerCase() === "true";
  }, z.boolean()),
  /**
   * Comma/space-separated authorized test recipients (10-digit national or 91…).
   * Empty = no live E2E sends possible.
   */
  WHATSAPP_E2E_ALLOWED_RECIPIENTS: z.string().optional().default(""),
  /** Safety-net TTL for the in-process job title and city catalog. Job saves invalidate sooner. */
  WHATSAPP_CATALOG_TTL_MS: z.coerce.number().int().min(15_000).max(600_000).default(60_000),
  /**
   * OpenAI API key for selective WhatsApp assist (never exposed to clients).
   * Leave empty to keep deterministic + Sarvam paths only.
   */
  OPENAI_API_KEY: z.string().optional().default(""),
  /**
   * OpenAI model id used when WHATSAPP_REPLY_MODE=openai.
   * Verified against OpenAI docs as of 2026-10: gpt-6-luna (efficient chat).
   * Override if your project has a different enabled model.
   */
  OPENAI_MODEL: z.string().trim().optional().default("gpt-6-luna"),
  /**
   * WhatsApp response engine. `llm` remains an alias for the previous OpenAI mode.
   * Sarvam mode uses Sarvam for intent understanding and final reply wording.
   */
  WHATSAPP_REPLY_MODE: z.preprocess(
    (value) => {
      const configured = String(value ?? "").trim().toLowerCase();
      if (configured === "llm") return "openai";
      if (configured) return configured;
      return process.env.WHATSAPP_OPENAI_ASSIST_ENABLED?.trim().toLowerCase() === "true"
        ? "openai"
        : "chatbot";
    },
    z.enum(["chatbot", "openai", "sarvam"]),
  ),
  /**
   * Feature flag: download + extract text from inbound image/document resumes.
   * Default off — inbox still persists media; bot does not auto-process files.
   */
  WHATSAPP_MEDIA_UNDERSTAND_ENABLED: z.preprocess((value) => {
    if (typeof value === "boolean") return value;
    return String(value ?? "")
      .trim()
      .toLowerCase() === "true";
  }, z.boolean()),
  /**
   * Independent OCR flag (tesseract.js). Does not auto-enable with media understand.
   * When false, scanned PDFs/images skip OCR and return a localized fallback.
   */
  WHATSAPP_OCR_ENABLED: z.preprocess((value) => {
    if (typeof value === "boolean") return value;
    return String(value ?? "")
      .trim()
      .toLowerCase() === "true";
  }, z.boolean()),
  /** Tesseract language packs, e.g. eng or eng+hin+tel. */
  WHATSAPP_OCR_LANGUAGES: z.string().trim().default("eng"),
  WHATSAPP_OCR_TIMEOUT_MS: z.coerce
    .number()
    .int()
    .min(5_000)
    .max(120_000)
    .default(45_000),
  WHATSAPP_OCR_MAX_PDF_PAGES: z.coerce.number().int().min(1).max(20).default(5),
  WHATSAPP_OCR_PDF_SCALE: z.coerce.number().min(0.5).max(2).default(1.5),
  WHATSAPP_MEDIA_MAX_BYTES: z.coerce
    .number()
    .int()
    .min(100_000)
    .max(16_000_000)
    .default(8_000_000),
  WHATSAPP_MEDIA_MAX_EXTRACT_CHARS: z.coerce
    .number()
    .int()
    .min(500)
    .max(50_000)
    .default(12_000),
  WHATSAPP_MEDIA_EXTRACT_TIMEOUT_MS: z.coerce
    .number()
    .int()
    .min(5_000)
    .max(180_000)
    .default(60_000),
  /** Max OpenAI completion tokens for a WhatsApp reply. */
  OPENAI_ASSIST_MAX_TOKENS: z.coerce.number().int().min(64).max(1024).default(280),
  /** OpenAI request timeout (ms). */
  OPENAI_ASSIST_TIMEOUT_MS: z.coerce
    .number()
    .int()
    .min(2_000)
    .max(60_000)
    .default(12_000),
  /** Sarvam final WhatsApp reply timeout and token budget. */
  SARVAM_REPLY_TIMEOUT_MS: z.coerce.number().int().min(2_000).max(60_000).default(15_000),
  SARVAM_REPLY_MAX_TOKENS: z.coerce.number().int().min(64).max(2048).default(512),
  /**
   * Optional BigDataCloud server-API key. When set, that server API is tried
   * before Photon. Empty keeps Photon as the server-side provider. Never
   * sent to the browser.
   */
  REVERSE_GEOCODE_API_KEY: z.string().optional().default(""),
  /**
   * Optional self-hosted Nominatim `/reverse` URL. When set, it is the only
   * provider. Must be a public http(s) URL with no credentials.
   */
  REVERSE_GEOCODE_BASE_URL: z.string().optional().default(""),
  /**
   * Cashfree Payment Gateway. `sandbox` uses sandbox.cashfree.com.
   * Keys come from the Cashfree merchant dashboard (Developers → API keys).
   * Never expose the secret key to clients.
   */
  CASHFREE_ENV: z.enum(["sandbox", "production"]).default("sandbox"),
  CASHFREE_APP_ID: z.string().trim().optional().default(""),
  CASHFREE_SECRET_KEY: z.string().trim().optional().default(""),
  CASHFREE_API_VERSION: z.string().trim().default("2025-01-01"),
  /**
   * Where Cashfree sends the browser after checkout. `{order_id}` is
   * replaced by Cashfree. Empty → FRONTEND_URL/employer/payments/status?order_id={order_id}
   */
  CASHFREE_RETURN_URL: z.string().trim().optional().default(""),
  CASHFREE_REQUEST_TIMEOUT_MS: z.coerce
    .number()
    .int()
    .min(2_000)
    .max(60_000)
    .default(15_000),
  /** Minutes before an unpaid Cashfree order expires (Cashfree minimum is 15). */
  PAYMENT_ORDER_EXPIRY_MINUTES: z.coerce.number().int().min(15).max(1440).default(30),
  /**
   * Seller ("Billed by") details printed on employer payment invoices.
   * INVOICE_SELLER_STATE decides the GST split: same state as the employer →
   * CGST + SGST, otherwise IGST. Empty → a single "GST" line.
   */
  INVOICE_SELLER_NAME: z.string().trim().optional().default("AsliJobs"),
  INVOICE_SELLER_ADDRESS: z.string().trim().optional().default(""),
  INVOICE_SELLER_STATE: z.string().trim().optional().default(""),
  INVOICE_SELLER_GSTIN: z.string().trim().toUpperCase().optional().default(""),
  INVOICE_SELLER_PAN: z.string().trim().toUpperCase().optional().default(""),
  INVOICE_SELLER_EMAIL: z.string().trim().optional().default(""),
  INVOICE_SELLER_PHONE: z.string().trim().optional().default(""),
  /** Services Accounting Code printed per line item (e.g. 998365). */
  INVOICE_SAC_CODE: z.string().trim().optional().default(""),
  /** Kill switch for paid checkout. Free plan and enforcement keep working. */
  PAYMENTS_ENABLED: z.preprocess((value) => {
    if (typeof value === "boolean") return value;
    const raw = String(value ?? "").trim().toLowerCase();
    return raw === "" ? true : raw === "true";
  }, z.boolean()),
  /**
   * When true, employer job submissions consume plan credits and are blocked
   * (HTTP 402) when none remain. When false, credits are still consumed if
   * available but submissions are never blocked.
   */
  SUBSCRIPTION_ENFORCEMENT_ENABLED: z.preprocess((value) => {
    if (typeof value === "boolean") return value;
    const raw = String(value ?? "").trim().toLowerCase();
    return raw === "" ? true : raw === "true";
  }, z.boolean()),
  /** Listing-expiry + stale-order reconcile sweep interval. Default 10 minutes. */
  SUBSCRIPTION_SWEEP_INTERVAL_MS: z.coerce
    .number()
    .int()
    .min(60_000)
    .max(86_400_000)
    .default(600_000),
  /**
   * Public MCP server at /mcp (AI assistants: ChatGPT, Claude, Gemini).
   * Read-only, public job data only. Empty → enabled; "false" turns it off (404).
   */
  MCP_ENABLED: z.preprocess((value) => {
    if (typeof value === "boolean") return value;
    const raw = String(value ?? "").trim().toLowerCase();
    return raw === "" ? true : raw === "true";
  }, z.boolean()),
  /** Requests per minute per IP on /mcp. */
  MCP_RATE_LIMIT_PER_MIN: z.coerce.number().int().min(1).max(10_000).default(60),
  /**
   * Extra comma-separated browser origins allowed to call /mcp. Requests
   * without an Origin header (server-side AI clients) are always allowed.
   */
  MCP_ALLOWED_ORIGINS: z.string().optional().default(""),
  /**
   * Hosts AI apps may use as OAuth redirect URIs when connecting a job
   * seeker's account (ChatGPT, Claude). localhost is also allowed outside production.
   */
  MCP_OAUTH_REDIRECT_HOSTS: z
    .string()
    .optional()
    .default("chatgpt.com,openai.com,claude.ai,claude.com"),
  /**
   * Website chatbot. Providers, keys, routing and caps are managed from the
   * operations dashboard (AI Chatbot page); these are only server-side guards.
   * 32+ character secret that encrypts provider API keys stored in MongoDB.
   * Empty outside production → derived from JWT_ACCESS_SECRET (dev only).
   */
  CHATBOT_SECRETS_KEY: z.string().optional().default(""),
  /** Chat messages per minute per IP (burst guard; daily caps live in the dashboard). */
  CHATBOT_RATE_LIMIT_PER_MIN: z.coerce.number().int().min(1).max(1_000).default(20),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error("Invalid environment variables:", parsed.error.flatten().fieldErrors);
  process.exit(1);
}

const DEV_SECRET_DEFAULTS = new Set([
  "aslijobs-dev-access-secret-change-me",
  "aslijobs-dev-refresh-secret-change-me",
  "aslijobs-dev-resume-access-secret-change-me",
]);

if (
  parsed.data.OTP_PROVIDER === "whatsapp" &&
  (!parsed.data.WHATSAPP_ACCESS_TOKEN.trim() ||
    !parsed.data.WHATSAPP_PHONE_NUMBER_ID.trim() ||
    !parsed.data.WHATSAPP_OTP_TEMPLATE_NAME.trim())
) {
  console.warn(
    "[AsliJobs OTP] WhatsApp OTP is selected but credentials or template are incomplete",
  );
}

// Hosted runtimes (Render) must never accept an empty Meta app secret even if
// NODE_ENV was left as development by misconfiguration.
if (
  process.env.RENDER === "true" &&
  parsed.data.NODE_ENV !== "production" &&
  !parsed.data.META_APP_SECRET.trim()
) {
  console.error(
    "Hosted runtime refused to start: META_APP_SECRET is required (NODE_ENV is not production).",
  );
  process.exit(1);
}

if (parsed.data.NODE_ENV === "production") {
  const secrets = [
    parsed.data.JWT_ACCESS_SECRET,
    parsed.data.JWT_REFRESH_SECRET,
    parsed.data.RESUME_ACCESS_SECRET,
  ];
  if (secrets.some((value) => DEV_SECRET_DEFAULTS.has(value))) {
    console.error(
      "Production refused to start: replace JWT/resume secret defaults in environment.",
    );
    process.exit(1);
  }
  if (!parsed.data.MONGO_URI?.trim()) {
    console.error("Production refused to start: MONGO_URI is required.");
    process.exit(1);
  }
  if (parsed.data.OTP_PROVIDER !== "whatsapp") {
    console.error(
      "Production refused to start: OTP_PROVIDER must be whatsapp.",
    );
    process.exit(1);
  }
  if (
    !parsed.data.WHATSAPP_ACCESS_TOKEN.trim() ||
    !parsed.data.WHATSAPP_PHONE_NUMBER_ID.trim() ||
    !parsed.data.WHATSAPP_OTP_TEMPLATE_NAME.trim()
  ) {
    console.error(
      "Production refused to start: WhatsApp OTP credentials and template are required.",
    );
    process.exit(1);
  }
  // Render (and similar hosts) use ephemeral disks — local uploads vanish on
  // redeploy and do not work across multiple instances.
  if (!parsed.data.REDIS_URL.trim()) {
    console.error(
      "Production warning: REDIS_URL is empty. WhatsApp notifications send inline and are not durable across restarts.",
    );
  }
  if (!parsed.data.WHATSAPP_VERIFY_TOKEN.trim()) {
    console.error(
      "Production warning: WHATSAPP_VERIFY_TOKEN is empty. Meta cannot verify the webhook.",
    );
  }
  if (!parsed.data.META_APP_SECRET.trim()) {
    console.error(
      "Production refused to start: META_APP_SECRET is required so webhook signatures cannot be bypassed.",
    );
    process.exit(1);
  }
  if (parsed.data.WHATSAPP_ALLOW_UNSIGNED_WEBHOOKS) {
    console.error(
      "Production refused to start: WHATSAPP_ALLOW_UNSIGNED_WEBHOOKS must be false.",
    );
    process.exit(1);
  }
  if (
    parsed.data.WHATSAPP_REPLY_MODE === "openai" &&
    (!parsed.data.OPENAI_API_KEY.trim() || !parsed.data.OPENAI_MODEL.trim())
  ) {
    console.error(
      "Production refused to start: WHATSAPP_REPLY_MODE=openai requires OPENAI_API_KEY and OPENAI_MODEL.",
    );
    process.exit(1);
  }
  if (parsed.data.WHATSAPP_REPLY_MODE === "sarvam" && !parsed.data.SARVAM_API_KEY.trim()) {
    console.error(
      "Production refused to start: WHATSAPP_REPLY_MODE=sarvam requires SARVAM_API_KEY.",
    );
    process.exit(1);
  }
  if (
    parsed.data.PAYMENTS_ENABLED &&
    parsed.data.CASHFREE_ENV === "production" &&
    (!parsed.data.CASHFREE_APP_ID.trim() || !parsed.data.CASHFREE_SECRET_KEY.trim())
  ) {
    console.error(
      "Production refused to start: CASHFREE_APP_ID and CASHFREE_SECRET_KEY are required when CASHFREE_ENV=production.",
    );
    process.exit(1);
  }
  if (parsed.data.CHATBOT_SECRETS_KEY.trim().length < 32) {
    console.error(
      "Production warning: CHATBOT_SECRETS_KEY is missing or shorter than 32 characters. Chatbot provider keys cannot be saved.",
    );
  }
  if (parsed.data.STORAGE_PROVIDER !== "cloudinary") {
    console.error(
      "Production refused to start: STORAGE_PROVIDER must be cloudinary.",
    );
    process.exit(1);
  }
  if (
    !parsed.data.CLOUDINARY_CLOUD_NAME?.trim() ||
    !parsed.data.CLOUDINARY_API_KEY?.trim() ||
    !parsed.data.CLOUDINARY_API_SECRET?.trim()
  ) {
    console.error(
      "Production refused to start: CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET are required.",
    );
    process.exit(1);
  }
}

export const env = {
  ...parsed.data,
  OTP_TEST_MODE:
    parsed.data.NODE_ENV === "production" ? false : parsed.data.OTP_TEST_MODE,
};
