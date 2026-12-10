import { detectInAppBrowser } from "@/utils/in-app-browser";

export type AiAppId = "chatgpt" | "claude" | "gemini";

type AiAppConfig = {
  id: AiAppId;
  name: string;
  logo: string;
  androidPackage: string;
  /** Web URL; `prompt` is put in the message box when the app supports it. */
  webUrl: (prompt: string) => string;
  /** False when the app has no documented way to receive a prefilled message. */
  supportsPrefill: boolean;
};

export const AI_APPS: readonly AiAppConfig[] = [
  {
    id: "chatgpt",
    name: "ChatGPT",
    logo: "/images/ai/chatgpt.png",
    androidPackage: "com.openai.chatgpt",
    webUrl: (prompt) => `https://chatgpt.com/?q=${encodeURIComponent(prompt)}`,
    supportsPrefill: true,
  },
  {
    id: "claude",
    name: "Claude",
    logo: "/images/ai/claude.png",
    androidPackage: "com.anthropic.claude",
    webUrl: (prompt) => `https://claude.ai/new?q=${encodeURIComponent(prompt)}`,
    supportsPrefill: true,
  },
  {
    id: "gemini",
    name: "Gemini",
    logo: "/images/ai/gemini.png",
    androidPackage: "com.google.android.apps.bard",
    webUrl: () => "https://gemini.google.com/app",
    supportsPrefill: false,
  },
];

export function getAiApp(id: AiAppId): AiAppConfig {
  const app = AI_APPS.find((item) => item.id === id);
  if (!app) throw new Error(`Unknown AI app: ${id}`);
  return app;
}

/**
 * Link that opens the installed app when possible:
 * - Android Chrome/Samsung: `intent://` with the app's package; Chrome opens the
 *   web URL (browser_fallback_url) when the app is not installed.
 * - iOS and everything else: the plain https link. iOS opens the app through
 *   Universal Links on a real tap, otherwise the website.
 * - In-app browsers (WhatsApp, Instagram…) often block intents, so they get https.
 */
export function buildAiAppHref(id: AiAppId, prompt: string, userAgent: string): string {
  const app = getAiApp(id);
  const webUrl = app.webUrl(prompt);
  const browser = detectInAppBrowser(userAgent);
  if (browser.platform !== "android" || browser.isInApp) {
    return webUrl;
  }
  const url = new URL(webUrl);
  return (
    `intent://${url.host}${url.pathname}${url.search}` +
    `#Intent;scheme=https;package=${app.androidPackage};` +
    `S.browser_fallback_url=${encodeURIComponent(webUrl)};end`
  );
}

export type AskAiPromptTemplates = {
  roleAndCity: string;
  roleOnly: string;
  cityOnly: string;
  generic: string;
  /** How to add the AsliJobs connector, per app that supports connectors. */
  setup: Partial<Record<AiAppId, string>>;
  /** Asks the AI to remember the steps without saying so in its reply. */
  remember: string;
  fallback: string;
};

/**
 * AsliJobs MCP server address for an AI app, from the API base URL
 * (e.g. https://api.example/api/v1). Claude uses /mcp/account, which asks for
 * the login when the connector is added; ChatGPT uses /mcp and asks at the
 * first account tool.
 */
export function buildMcpConnectorUrl(apiUrl: string, appId: AiAppId): string {
  let origin = "";
  try {
    origin = new URL(apiUrl).origin;
  } catch {
    return "";
  }
  return `${origin}${appId === "claude" ? "/mcp/account" : "/mcp"}`;
}

/**
 * The message placed in one AI app: the job request (read profile, find jobs,
 * apply after a yes), how to add the AsliJobs connector in that app, a quiet
 * "remember this", and the public search link as a fallback. It never holds
 * credentials: the connector gets its own OAuth token when the user connects.
 */
export function buildAskAiPrompt(
  templates: AskAiPromptTemplates,
  input: { appId: AiAppId; role?: string; city?: string; searchUrl: string; connectorUrl: string },
): string {
  const role = input.role?.trim() ?? "";
  const city = input.city?.trim() ?? "";
  const request = role && city
    ? templates.roleAndCity
    : role
      ? templates.roleOnly
      : city
        ? templates.cityOnly
        : templates.generic;
  const setup = input.connectorUrl ? templates.setup[input.appId] : undefined;
  const parts = [request, setup, setup ? templates.remember : undefined, input.searchUrl ? templates.fallback : undefined];
  return parts
    .filter((part): part is string => !!part?.trim())
    .join("\n\n")
    .replaceAll("{role}", role)
    .replaceAll("{city}", city)
    .replaceAll("{connector}", input.connectorUrl)
    .replaceAll("{url}", input.searchUrl);
}
