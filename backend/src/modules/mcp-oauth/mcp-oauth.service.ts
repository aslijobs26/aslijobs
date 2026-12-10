import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import jwt from "jsonwebtoken";
import { env } from "../../config/env.js";
import type { McpOAuthStore, OAuthRequestRecord } from "./mcp-oauth.store.js";

/**
 * Minimal OAuth 2.1 authorization server (PKCE S256, public clients, dynamic
 * client registration) so ChatGPT and Claude can connect to a job seeker's
 * AsliJobs account. The job seeker logs in on the AsliJobs website and taps
 * "Connect"; the AI app gets a short-lived access token for the MCP server.
 */

export const MCP_SCOPE = "jobs";
const ACCESS_TTL_SECONDS = 60 * 60;
const REFRESH_TTL_MS = 90 * 24 * 60 * 60 * 1000;
const REQUEST_TTL_MS = 10 * 60 * 1000;
const CODE_TTL_MS = 5 * 60 * 1000;
/**
 * An old refresh token used again within this window is a client retry (lost
 * response, parallel refresh): refused, but the connection stays. Used later,
 * it was probably stolen: the whole connection is revoked (OAuth 2.1 §4.3.1).
 */
const REFRESH_REUSE_GRACE_MS = 2 * 60 * 1000;

export type McpOAuthConfig = {
  issuer: string;
  /** MCP resource URLs this server issues tokens for (first one is canonical). */
  resources: string[];
  frontendUrl: string;
  tokenSecret: Buffer;
  allowedRedirectHosts: string[];
  allowLoopbackRedirects: boolean;
};

export function defaultMcpOAuthConfig(): McpOAuthConfig {
  const issuer = new URL(env.PUBLIC_API_URL).origin;
  return {
    issuer,
    resources: [`${issuer}/mcp`, `${issuer}/mcp/account`],
    frontendUrl: env.FRONTEND_URL.replace(/\/+$/, ""),
    // Derived key: MCP tokens can never be confused with website login tokens.
    tokenSecret: createHmac("sha256", env.JWT_ACCESS_SECRET).update("aslijobs-mcp-oauth-access").digest(),
    allowedRedirectHosts: env.MCP_OAUTH_REDIRECT_HOSTS.split(",")
      .map((value) => value.trim().toLowerCase())
      .filter(Boolean),
    allowLoopbackRedirects: env.NODE_ENV !== "production",
  };
}

export class OAuthError extends Error {
  constructor(
    readonly error: string,
    readonly description: string,
    readonly status = 400,
  ) {
    super(description);
    this.name = "OAuthError";
  }
}

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");
const randomToken = (bytes = 32) => randomBytes(bytes).toString("base64url");

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

export function pkceChallengeFromVerifier(verifier: string): string {
  return createHash("sha256").update(verifier).digest("base64url");
}

function hostMatches(host: string, allowed: string): boolean {
  return host === allowed || host.endsWith(`.${allowed}`);
}

export function isAllowedRedirectUri(value: string, config: McpOAuthConfig): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.hash || url.username || url.password) return false;
  const host = url.hostname.toLowerCase();
  if (config.allowLoopbackRedirects && (host === "localhost" || host === "127.0.0.1")) {
    return url.protocol === "http:" || url.protocol === "https:";
  }
  return url.protocol === "https:" && config.allowedRedirectHosts.some((allowed) => hostMatches(host, allowed));
}

export type AiAppIdentity = { appId: "chatgpt" | "claude" | "other"; appName: string };

/** Name shown on the consent screen comes from the verified redirect host, not the self-declared client name. */
export function identifyAiApp(redirectUri: string, clientName: string): AiAppIdentity {
  let host = "";
  try {
    host = new URL(redirectUri).hostname.toLowerCase();
  } catch {
    // fall through
  }
  if (["chatgpt.com", "openai.com"].some((allowed) => hostMatches(host, allowed))) {
    return { appId: "chatgpt", appName: "ChatGPT" };
  }
  if (["claude.ai", "claude.com", "anthropic.com"].some((allowed) => hostMatches(host, allowed))) {
    return { appId: "claude", appName: "Claude" };
  }
  const name = clientName.replace(/[^\p{L}\p{N} ._-]/gu, "").trim().slice(0, 40);
  return { appId: "other", appName: name || host || "AI app" };
}

export function authorizationServerMetadata(config: McpOAuthConfig) {
  return {
    issuer: config.issuer,
    authorization_endpoint: `${config.issuer}/oauth/authorize`,
    token_endpoint: `${config.issuer}/oauth/token`,
    registration_endpoint: `${config.issuer}/oauth/register`,
    revocation_endpoint: `${config.issuer}/oauth/revoke`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
    revocation_endpoint_auth_methods_supported: ["none"],
    scopes_supported: [MCP_SCOPE],
    service_documentation: `${config.frontendUrl}/help-center`,
  };
}

export function protectedResourceMetadata(config: McpOAuthConfig, resource = config.resources[0]!) {
  return {
    resource,
    authorization_servers: [config.issuer],
    scopes_supported: [MCP_SCOPE],
    bearer_methods_supported: ["header"],
    resource_name: "AsliJobs",
    resource_documentation: `${config.frontendUrl}/help-center`,
  };
}

export function protectedResourceMetadataUrl(config: McpOAuthConfig): string {
  return `${config.issuer}/.well-known/oauth-protected-resource`;
}

function str(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

// ---------- registration ----------

export async function registerClient(store: McpOAuthStore, config: McpOAuthConfig, body: Record<string, unknown>) {
  const redirectUris = Array.isArray(body.redirect_uris) ? body.redirect_uris.map(str).filter(Boolean) : [];
  if (redirectUris.length === 0 || redirectUris.length > 5) {
    throw new OAuthError("invalid_redirect_uri", "redirect_uris must list 1 to 5 URLs");
  }
  for (const uri of redirectUris) {
    if (!isAllowedRedirectUri(uri, config)) {
      throw new OAuthError("invalid_redirect_uri", `Redirect URI not allowed: ${uri}`);
    }
  }
  const authMethod = str(body.token_endpoint_auth_method) || "none";
  if (authMethod !== "none") {
    throw new OAuthError("invalid_client_metadata", "Only public clients (token_endpoint_auth_method=none) are supported");
  }
  const clientName = str(body.client_name).slice(0, 100);
  const clientId = `aj_${randomToken(18)}`;
  const createdAt = new Date();
  await store.createClient({ clientId, clientName, redirectUris, createdAt });
  return {
    client_id: clientId,
    client_id_issued_at: Math.floor(createdAt.getTime() / 1000),
    client_name: clientName,
    redirect_uris: redirectUris,
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    token_endpoint_auth_method: "none",
    scope: MCP_SCOPE,
  };
}

// ---------- authorization ----------

export type AuthorizeOutcome =
  | { kind: "consent"; url: string }
  | { kind: "redirect"; url: string }
  | { kind: "error"; status: number; message: string };

function withParams(base: string, params: Record<string, string>): string {
  const url = new URL(base);
  for (const [key, value] of Object.entries(params)) {
    if (value) url.searchParams.set(key, value);
  }
  return url.toString();
}

export async function startAuthorization(
  store: McpOAuthStore,
  config: McpOAuthConfig,
  query: Record<string, unknown>,
  now = new Date(),
): Promise<AuthorizeOutcome> {
  const clientId = str(query.client_id);
  const redirectUri = str(query.redirect_uri);
  const client = clientId ? await store.findClient(clientId) : null;
  // Without a known client and exact redirect URI we must not redirect anywhere.
  if (!client) return { kind: "error", status: 400, message: "Unknown client. Please reconnect AsliJobs from your AI app." };
  if (!redirectUri || !client.redirectUris.includes(redirectUri)) {
    return { kind: "error", status: 400, message: "Redirect URI does not match this client." };
  }

  const state = str(query.state);
  const fail = (error: string, description: string): AuthorizeOutcome => ({
    kind: "redirect",
    url: withParams(redirectUri, { error, error_description: description, state, iss: config.issuer }),
  });

  if (str(query.response_type) !== "code") return fail("unsupported_response_type", "response_type must be code");
  const codeChallenge = str(query.code_challenge);
  // S256 challenge = base64url(SHA-256) = exactly 43 characters.
  if (!/^[A-Za-z0-9_-]{43}$/.test(codeChallenge) || str(query.code_challenge_method) !== "S256") {
    return fail("invalid_request", "PKCE with code_challenge_method=S256 is required");
  }
  const resource = str(query.resource);
  if (resource && !config.resources.includes(resource.replace(/\/+$/, ""))) {
    return fail("invalid_target", "Unknown resource");
  }
  const requested = str(query.scope).split(/\s+/).filter(Boolean);
  if (requested.some((scope) => scope !== MCP_SCOPE)) return fail("invalid_scope", `Only the "${MCP_SCOPE}" scope is supported`);

  const requestId = randomToken(24);
  await store.createRequest({
    requestId,
    clientId,
    redirectUri,
    state,
    codeChallenge,
    scope: MCP_SCOPE,
    resource: resource.replace(/\/+$/, "") || config.resources[0]!,
    status: "pending",
    expiresAt: new Date(now.getTime() + REQUEST_TTL_MS),
  });
  return { kind: "consent", url: withParams(`${config.frontendUrl}/connect`, { request: requestId }) };
}

async function loadPendingRequest(store: McpOAuthStore, requestId: string, now: Date): Promise<OAuthRequestRecord> {
  const request = requestId ? await store.findRequest(requestId) : null;
  if (!request || request.expiresAt.getTime() <= now.getTime()) {
    throw new OAuthError("request_expired", "This connect link has expired. Please try again from your AI app.", 410);
  }
  if (request.status !== "pending") {
    throw new OAuthError("request_used", "This connect link was already used. Please try again from your AI app.", 409);
  }
  return request;
}

export async function getRequestInfo(store: McpOAuthStore, requestId: string, now = new Date()) {
  const request = await loadPendingRequest(store, requestId, now);
  const client = await store.findClient(request.clientId);
  return identifyAiApp(request.redirectUri, client?.clientName ?? "");
}

export async function approveRequest(
  store: McpOAuthStore,
  config: McpOAuthConfig,
  requestId: string,
  jobSeekerId: string,
  now = new Date(),
): Promise<{ redirectUrl: string }> {
  const request = await loadPendingRequest(store, requestId, now);
  const code = randomToken(32);
  await store.updateRequest(requestId, {
    status: "approved",
    jobSeekerId,
    codeHash: sha256(code),
    codeExpiresAt: new Date(now.getTime() + CODE_TTL_MS),
  });
  return { redirectUrl: withParams(request.redirectUri, { code, state: request.state, iss: config.issuer }) };
}

export async function denyRequest(
  store: McpOAuthStore,
  config: McpOAuthConfig,
  requestId: string,
  now = new Date(),
): Promise<{ redirectUrl: string }> {
  const request = await loadPendingRequest(store, requestId, now);
  await store.updateRequest(requestId, { status: "denied" });
  return {
    redirectUrl: withParams(request.redirectUri, {
      error: "access_denied",
      error_description: "The user did not connect AsliJobs",
      state: request.state,
      iss: config.issuer,
    }),
  };
}

// ---------- tokens ----------

type AccessClaims = { typ: "mcp_access"; gid: string; scope: string; sub: string };

function issueAccessToken(config: McpOAuthConfig, grantId: string, jobSeekerId: string, resource: string): string {
  return jwt.sign({ typ: "mcp_access", gid: grantId, scope: MCP_SCOPE }, config.tokenSecret, {
    algorithm: "HS256",
    subject: jobSeekerId,
    audience: resource,
    issuer: config.issuer,
    expiresIn: ACCESS_TTL_SECONDS,
  });
}

function tokenResponse(accessToken: string, refreshToken: string) {
  return {
    access_token: accessToken,
    token_type: "Bearer",
    expires_in: ACCESS_TTL_SECONDS,
    refresh_token: refreshToken,
    scope: MCP_SCOPE,
  };
}

export async function exchangeToken(
  store: McpOAuthStore,
  config: McpOAuthConfig,
  body: Record<string, unknown>,
  now = new Date(),
) {
  const grantType = str(body.grant_type);
  const clientId = str(body.client_id);

  if (grantType === "authorization_code") {
    const code = str(body.code);
    const request = code ? await store.findRequestByCodeHash(sha256(code)) : null;
    if (
      !request ||
      request.status !== "approved" ||
      !request.jobSeekerId ||
      !request.codeExpiresAt ||
      request.codeExpiresAt.getTime() <= now.getTime()
    ) {
      throw new OAuthError("invalid_grant", "Authorization code is invalid or expired");
    }
    if (request.clientId !== clientId) throw new OAuthError("invalid_grant", "Code was issued to another client");
    if (request.redirectUri !== str(body.redirect_uri)) throw new OAuthError("invalid_grant", "redirect_uri does not match");
    const verifier = str(body.code_verifier);
    if (!verifier || !safeEqual(pkceChallengeFromVerifier(verifier), request.codeChallenge)) {
      throw new OAuthError("invalid_grant", "PKCE verification failed");
    }
    if (!(await store.markCodeUsed(request.requestId, now))) {
      throw new OAuthError("invalid_grant", "Authorization code was already used");
    }
    const refreshToken = randomToken(32);
    const grantId = randomToken(16);
    await store.createGrant({
      grantId,
      clientId,
      jobSeekerId: request.jobSeekerId,
      scope: MCP_SCOPE,
      refreshTokenHash: sha256(refreshToken),
      refreshExpiresAt: new Date(now.getTime() + REFRESH_TTL_MS),
      createdAt: now,
    });
    return tokenResponse(issueAccessToken(config, grantId, request.jobSeekerId, request.resource), refreshToken);
  }

  if (grantType === "refresh_token") {
    const presented = str(body.refresh_token);
    const presentedHash = presented ? sha256(presented) : "";
    const grant = presentedHash ? await store.findGrantByRefreshHash(presentedHash) : null;
    if (!grant && presentedHash) {
      const replaced = await store.findGrantByPreviousRefreshHash(presentedHash);
      if (
        replaced &&
        !replaced.revokedAt &&
        (!replaced.rotatedAt || now.getTime() - replaced.rotatedAt.getTime() > REFRESH_REUSE_GRACE_MS)
      ) {
        await store.updateGrant(replaced.grantId, { revokedAt: now });
      }
    }
    if (!grant || grant.revokedAt || grant.refreshExpiresAt.getTime() <= now.getTime()) {
      throw new OAuthError("invalid_grant", "Refresh token is invalid or expired");
    }
    if (grant.clientId !== clientId) throw new OAuthError("invalid_grant", "Refresh token was issued to another client");
    // Rotate: the old refresh token stops working; staying connected renews for 90 days.
    const refreshToken = randomToken(32);
    await store.updateGrant(grant.grantId, {
      refreshTokenHash: sha256(refreshToken),
      previousRefreshTokenHash: presentedHash,
      rotatedAt: now,
      refreshExpiresAt: new Date(now.getTime() + REFRESH_TTL_MS),
      lastUsedAt: now,
    });
    const resource = str(body.resource).replace(/\/+$/, "");
    const audience = config.resources.includes(resource) ? resource : config.resources[0]!;
    return tokenResponse(issueAccessToken(config, grant.grantId, grant.jobSeekerId, audience), refreshToken);
  }

  throw new OAuthError("unsupported_grant_type", "grant_type must be authorization_code or refresh_token");
}

export async function revokeToken(store: McpOAuthStore, body: Record<string, unknown>, now = new Date()): Promise<void> {
  const token = str(body.token);
  if (!token) return;
  const grant = await store.findGrantByRefreshHash(sha256(token));
  if (grant && !grant.revokedAt) await store.updateGrant(grant.grantId, { revokedAt: now });
}

/** Verifies an MCP bearer token. Returns null for anything invalid, expired or revoked. */
export async function verifyAccessToken(
  store: McpOAuthStore,
  config: McpOAuthConfig,
  token: string,
): Promise<{ jobSeekerId: string; grantId: string } | null> {
  let claims: AccessClaims;
  try {
    claims = jwt.verify(token, config.tokenSecret, {
      algorithms: ["HS256"],
      issuer: config.issuer,
      audience: config.resources as [string, ...string[]],
    }) as AccessClaims;
  } catch {
    return null;
  }
  if (claims.typ !== "mcp_access" || !claims.gid || !claims.sub) return null;
  const grant = await store.findGrant(claims.gid);
  if (!grant || grant.revokedAt || grant.jobSeekerId !== claims.sub) return null;
  return { jobSeekerId: claims.sub, grantId: claims.gid };
}
