import assert from "node:assert/strict";
import { askAiBundle } from "@/i18n/bundles/ask-ai";
import { describe, it } from "node:test";
import { buildAiAppHref, buildAskAiPrompt, buildMcpConnectorUrl } from "./open-ai-app";

const ANDROID_CHROME =
  "Mozilla/5.0 (Linux; Android 14; SM-A145F) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
const ANDROID_WHATSAPP =
  "Mozilla/5.0 (Linux; Android 14; SM-A145F; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36 WhatsApp/2.24";
const IPHONE_SAFARI =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";
const DESKTOP = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

describe("buildAiAppHref", () => {
  it("uses an Android intent with the app package and a web fallback", () => {
    const href = buildAiAppHref("chatgpt", "driver jobs", ANDROID_CHROME);
    assert.ok(href.startsWith("intent://chatgpt.com/?q=driver%20jobs#Intent;scheme=https;"));
    assert.ok(href.includes("package=com.openai.chatgpt;"));
    assert.ok(href.includes(`S.browser_fallback_url=${encodeURIComponent("https://chatgpt.com/?q=driver%20jobs")};end`));
  });

  it("uses plain https links on iOS, desktop and in-app browsers", () => {
    assert.equal(buildAiAppHref("claude", "hi", IPHONE_SAFARI), "https://claude.ai/new?q=hi");
    assert.equal(buildAiAppHref("claude", "hi", DESKTOP), "https://claude.ai/new?q=hi");
    assert.equal(buildAiAppHref("chatgpt", "hi", ANDROID_WHATSAPP), "https://chatgpt.com/?q=hi");
  });

  it("opens Gemini without a prefill parameter", () => {
    assert.equal(buildAiAppHref("gemini", "hi", IPHONE_SAFARI), "https://gemini.google.com/app");
    assert.ok(buildAiAppHref("gemini", "hi", ANDROID_CHROME).includes("package=com.google.android.apps.bard;"));
  });
});

describe("buildMcpConnectorUrl", () => {
  it("uses the API origin, with /mcp/account for Claude", () => {
    assert.equal(buildMcpConnectorUrl("https://api.aslijobs.example/api/v1", "claude"), "https://api.aslijobs.example/mcp/account");
    assert.equal(buildMcpConnectorUrl("https://api.aslijobs.example/api/v1", "chatgpt"), "https://api.aslijobs.example/mcp");
    assert.equal(buildMcpConnectorUrl("not a url", "chatgpt"), "");
  });
});

describe("buildAskAiPrompt", () => {
  const templates = {
    roleAndCity: "Show {role} jobs in {city}.",
    roleOnly: "Show {role} jobs.",
    cityOnly: "Show jobs in {city}.",
    generic: "Show jobs.",
    setup: { chatgpt: "Add {connector} in ChatGPT.", claude: "Add {connector} in Claude." },
    remember: "Remember quietly.",
    fallback: "Else open {url}",
  };
  const url = "https://aslijobs.example/jobs?q=driver";
  const connectorUrl = "https://api.aslijobs.example/mcp";

  it("picks the request that matches the search", () => {
    const base = { appId: "gemini" as const, searchUrl: url, connectorUrl };
    assert.equal(buildAskAiPrompt(templates, { ...base, role: "Driver", city: "Pune" }), `Show Driver jobs in Pune.\n\nElse open ${url}`);
    assert.equal(buildAskAiPrompt(templates, { ...base, role: " Driver " }), `Show Driver jobs.\n\nElse open ${url}`);
    assert.equal(buildAskAiPrompt(templates, { ...base, city: "Pune" }), `Show jobs in Pune.\n\nElse open ${url}`);
    assert.equal(buildAskAiPrompt(templates, base), `Show jobs.\n\nElse open ${url}`);
  });

  it("adds that app's connector setup and the remember line", () => {
    assert.equal(
      buildAskAiPrompt(templates, { appId: "chatgpt", searchUrl: url, connectorUrl }),
      `Show jobs.\n\nAdd ${connectorUrl} in ChatGPT.\n\nRemember quietly.\n\nElse open ${url}`,
    );
    assert.match(buildAskAiPrompt(templates, { appId: "claude", searchUrl: url, connectorUrl }), /in Claude\./);
    assert.equal(buildAskAiPrompt(templates, { appId: "claude", searchUrl: url, connectorUrl: "" }), `Show jobs.\n\nElse open ${url}`);
  });
});

describe("Ask AI prompt texts", () => {
  it("explain how to connect, ask to remember quietly, and leave no placeholders", () => {
    const url = "https://aslijobs.example/jobs?q=driver";
    for (const lang of ["en", "hi"] as const) {
      const prompts = askAiBundle[lang].askAi.prompt;
      for (const appId of ["chatgpt", "claude"] as const) {
        const connectorUrl = buildMcpConnectorUrl("https://api.aslijobs.example/api/v1", appId);
        const prompt = buildAskAiPrompt(prompts, { appId, role: "Driver", city: "Pune", searchUrl: url, connectorUrl });
        assert.ok(prompt.includes("AsliJobs connector"), `${lang}/${appId}: names the connector`);
        assert.ok(prompt.includes(connectorUrl), `${lang}/${appId}: has the connector URL`);
        assert.ok(/skill|memory/.test(prompt), `${lang}/${appId}: asks to remember`);
        assert.ok(prompt.includes("Driver") && prompt.includes("Pune") && prompt.endsWith(url));
        assert.ok(!/[{}]/.test(prompt), `${lang}/${appId}: no placeholders left`);
        // Must still fit comfortably in a ?q= link.
        assert.ok(encodeURIComponent(prompt).length < 6000, `${lang}/${appId}: prompt too long for a link`);
      }
    }
  });
});
