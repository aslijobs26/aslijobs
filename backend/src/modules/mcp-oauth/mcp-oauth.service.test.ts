import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { describe, it } from "node:test";
import jwt from "jsonwebtoken";
import {
  OAuthError,
  approveRequest,
  denyRequest,
  exchangeToken,
  getRequestInfo,
  identifyAiApp,
  isAllowedRedirectUri,
  pkceChallengeFromVerifier,
  registerClient,
  revokeToken,
  startAuthorization,
  verifyAccessToken,
  type McpOAuthConfig,
} from "./mcp-oauth.service.js";
import { createMemoryMcpOAuthStore } from "./mcp-oauth.store.js";

const CONFIG: McpOAuthConfig = {
  issuer: "https://api.aslijobs.example",
  resources: ["https://api.aslijobs.example/mcp", "https://api.aslijobs.example/mcp/account"],
  frontendUrl: "https://aslijobs.example",
  tokenSecret: randomBytes(32),
  allowedRedirectHosts: ["chatgpt.com", "claude.ai"],
  allowLoopbackRedirects: false,
};

const CHATGPT_REDIRECT = "https://chatgpt.com/connector_platform_oauth_redirect";
const VERIFIER = "a".repeat(43) + "-verifier-value";

async function setup() {
  const store = createMemoryMcpOAuthStore();
  const client = await registerClient(store, CONFIG, { client_name: "ChatGPT", redirect_uris: [CHATGPT_REDIRECT] });
  return { store, clientId: client.client_id };
}

async function authorize(store: ReturnType<typeof createMemoryMcpOAuthStore>, clientId: string, extra: Record<string, string> = {}) {
  const outcome = await startAuthorization(store, CONFIG, {
    client_id: clientId,
    redirect_uri: CHATGPT_REDIRECT,
    response_type: "code",
    code_challenge: pkceChallengeFromVerifier(VERIFIER),
    code_challenge_method: "S256",
    state: "xyz",
    scope: "jobs",
    resource: "https://api.aslijobs.example/mcp",
    ...extra,
  });
  return outcome;
}

function requestIdFrom(url: string): string {
  return new URL(url).searchParams.get("request") ?? "";
}

async function connect() {
  const { store, clientId } = await setup();
  const outcome = await authorize(store, clientId);
  assert.equal(outcome.kind, "consent");
  const requestId = requestIdFrom(outcome.kind === "consent" ? outcome.url : "");
  const { redirectUrl } = await approveRequest(store, CONFIG, requestId, "seeker-1");
  const code = new URL(redirectUrl).searchParams.get("code") ?? "";
  const tokens = await exchangeToken(store, CONFIG, {
    grant_type: "authorization_code",
    code,
    client_id: clientId,
    redirect_uri: CHATGPT_REDIRECT,
    code_verifier: VERIFIER,
  });
  return { store, clientId, code, tokens, redirectUrl, requestId };
}

describe("MCP OAuth: registration and redirects", () => {
  it("only allows ChatGPT/Claude https redirect URIs", () => {
    assert.equal(isAllowedRedirectUri(CHATGPT_REDIRECT, CONFIG), true);
    assert.equal(isAllowedRedirectUri("https://claude.ai/api/mcp/auth_callback", CONFIG), true);
    assert.equal(isAllowedRedirectUri("http://chatgpt.com/cb", CONFIG), false);
    assert.equal(isAllowedRedirectUri("https://evil.example/cb", CONFIG), false);
    assert.equal(isAllowedRedirectUri("https://chatgpt.com.evil.example/cb", CONFIG), false);
    assert.equal(isAllowedRedirectUri("http://localhost:6274/cb", CONFIG), false);
    assert.equal(isAllowedRedirectUri("http://localhost:6274/cb", { ...CONFIG, allowLoopbackRedirects: true }), true);
  });

  it("rejects registration with a foreign redirect URI", async () => {
    const store = createMemoryMcpOAuthStore();
    await assert.rejects(
      registerClient(store, CONFIG, { redirect_uris: ["https://evil.example/cb"] }),
      (error: unknown) => error instanceof OAuthError && error.error === "invalid_redirect_uri",
    );
  });

  it("names the app from the redirect host, not the self-declared name", () => {
    assert.deepEqual(identifyAiApp(CHATGPT_REDIRECT, "Totally Claude"), { appId: "chatgpt", appName: "ChatGPT" });
    assert.deepEqual(identifyAiApp("https://claude.ai/api/mcp/auth_callback", ""), { appId: "claude", appName: "Claude" });
  });

  it("never redirects for an unknown client or a mismatched redirect URI", async () => {
    const { store, clientId } = await setup();
    assert.equal((await startAuthorization(store, CONFIG, { client_id: "nope", redirect_uri: CHATGPT_REDIRECT })).kind, "error");
    const outcome = await startAuthorization(store, CONFIG, { client_id: clientId, redirect_uri: "https://chatgpt.com/other" });
    assert.equal(outcome.kind, "error");
  });

  it("requires PKCE S256", async () => {
    const { store, clientId } = await setup();
    const outcome = await authorize(store, clientId, { code_challenge_method: "plain" });
    assert.equal(outcome.kind, "redirect");
    assert.match(outcome.kind === "redirect" ? outcome.url : "", /error=invalid_request/);
  });

  it("rejects a malformed PKCE challenge", async () => {
    const { store, clientId } = await setup();
    const outcome = await authorize(store, clientId, { code_challenge: "short" });
    assert.equal(outcome.kind, "redirect");
    assert.match(outcome.kind === "redirect" ? outcome.url : "", /error=invalid_request/);
  });
});

describe("MCP OAuth: refresh token reuse", () => {
  const refresh = (store: ReturnType<typeof createMemoryMcpOAuthStore>, clientId: string, token: string, now: Date) =>
    exchangeToken(store, CONFIG, { grant_type: "refresh_token", refresh_token: token, client_id: clientId }, now);

  it("keeps the connection when an old token is retried right after rotation", async () => {
    const { store, clientId, tokens } = await connect();
    const t0 = new Date();
    const fresh = await refresh(store, clientId, tokens.refresh_token, t0);
    await assert.rejects(refresh(store, clientId, tokens.refresh_token, new Date(t0.getTime() + 30_000)));
    assert.ok(await verifyAccessToken(store, CONFIG, fresh.access_token));
    assert.ok(await refresh(store, clientId, fresh.refresh_token, new Date(t0.getTime() + 60_000)));
  });

  it("revokes the whole connection when an old token is reused later", async () => {
    const { store, clientId, tokens } = await connect();
    const t0 = new Date();
    const fresh = await refresh(store, clientId, tokens.refresh_token, t0);
    await assert.rejects(refresh(store, clientId, tokens.refresh_token, new Date(t0.getTime() + 10 * 60_000)));
    assert.equal(await verifyAccessToken(store, CONFIG, fresh.access_token), null);
    await assert.rejects(refresh(store, clientId, fresh.refresh_token, new Date(t0.getTime() + 11 * 60_000)));
  });
});

describe("MCP OAuth: connect flow", () => {
  it("sends the user to the website connect page and back with a code", async () => {
    const { tokens, redirectUrl, requestId, store } = await connect();
    const back = new URL(redirectUrl);
    assert.equal(back.origin + back.pathname, CHATGPT_REDIRECT);
    assert.equal(back.searchParams.get("state"), "xyz");
    assert.equal(back.searchParams.get("iss"), CONFIG.issuer);
    assert.equal(tokens.token_type, "Bearer");
    assert.ok(tokens.refresh_token);
    // The connect link can't be approved twice.
    await assert.rejects(approveRequest(store, CONFIG, requestId, "seeker-2"));
  });

  it("issues tokens that verify only for the MCP resource", async () => {
    const { store, tokens } = await connect();
    assert.deepEqual(
      (await verifyAccessToken(store, CONFIG, tokens.access_token))?.jobSeekerId,
      "seeker-1",
    );
    const decoded = jwt.decode(tokens.access_token) as Record<string, unknown>;
    assert.equal(decoded.aud, "https://api.aslijobs.example/mcp");
    assert.equal(decoded.sub, "seeker-1");
    // A website login token signed with another key is not accepted.
    const forged = jwt.sign({ typ: "mcp_access", gid: "x" }, "other-secret", { subject: "seeker-1" });
    assert.equal(await verifyAccessToken(store, CONFIG, forged), null);
  });

  it("rejects code reuse, wrong verifier and wrong client", async () => {
    const { store, clientId, code } = await connect();
    await assert.rejects(
      exchangeToken(store, CONFIG, {
        grant_type: "authorization_code",
        code,
        client_id: clientId,
        redirect_uri: CHATGPT_REDIRECT,
        code_verifier: VERIFIER,
      }),
      /already used|invalid/,
    );

    const fresh = await setup();
    const outcome = await authorize(fresh.store, fresh.clientId);
    const requestId = requestIdFrom(outcome.kind === "consent" ? outcome.url : "");
    const { redirectUrl } = await approveRequest(fresh.store, CONFIG, requestId, "seeker-1");
    const freshCode = new URL(redirectUrl).searchParams.get("code") ?? "";
    await assert.rejects(
      exchangeToken(fresh.store, CONFIG, {
        grant_type: "authorization_code",
        code: freshCode,
        client_id: fresh.clientId,
        redirect_uri: CHATGPT_REDIRECT,
        code_verifier: "wrong-verifier-wrong-verifier-wrong-verifier",
      }),
      /PKCE/,
    );
  });

  it("rotates refresh tokens and stops working after revoke", async () => {
    const { store, clientId, tokens } = await connect();
    const refreshed = await exchangeToken(store, CONFIG, {
      grant_type: "refresh_token",
      refresh_token: tokens.refresh_token,
      client_id: clientId,
    });
    assert.notEqual(refreshed.refresh_token, tokens.refresh_token);
    await assert.rejects(
      exchangeToken(store, CONFIG, { grant_type: "refresh_token", refresh_token: tokens.refresh_token, client_id: clientId }),
      /invalid or expired/,
    );

    await revokeToken(store, { token: refreshed.refresh_token });
    assert.equal(await verifyAccessToken(store, CONFIG, refreshed.access_token), null);
  });

  it("disconnect-all revokes every grant for the job seeker", async () => {
    const { store, tokens } = await connect();
    assert.equal(await store.revokeGrantsForSeeker("seeker-1", new Date()), 1);
    assert.equal(await verifyAccessToken(store, CONFIG, tokens.access_token), null);
  });

  it("deny sends access_denied back to the AI app", async () => {
    const { store, clientId } = await setup();
    const outcome = await authorize(store, clientId);
    const requestId = requestIdFrom(outcome.kind === "consent" ? outcome.url : "");
    assert.deepEqual(await getRequestInfo(store, requestId), { appId: "chatgpt", appName: "ChatGPT" });
    const { redirectUrl } = await denyRequest(store, CONFIG, requestId);
    assert.equal(new URL(redirectUrl).searchParams.get("error"), "access_denied");
  });

  it("expired connect links can't be used", async () => {
    const { store, clientId } = await setup();
    const outcome = await authorize(store, clientId);
    const requestId = requestIdFrom(outcome.kind === "consent" ? outcome.url : "");
    const later = new Date(Date.now() + 11 * 60 * 1000);
    await assert.rejects(approveRequest(store, CONFIG, requestId, "seeker-1", later), /expired/);
  });
});
