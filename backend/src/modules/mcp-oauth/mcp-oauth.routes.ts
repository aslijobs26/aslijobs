import { Router, type Request, type Response } from "express";
import rateLimit from "express-rate-limit";
import { env } from "../../config/env.js";
import { HTTP_STATUS } from "../../constants/http-status.js";
import { AppError } from "../../middleware/error.middleware.js";
import { requireJobSeekerAuth } from "../../middleware/job-seeker-auth.middleware.js";
import { asyncHandler } from "../../utils/async-handler.js";
import { sendSuccess } from "../../utils/api-response.js";
import {
  OAuthError,
  approveRequest,
  authorizationServerMetadata,
  defaultMcpOAuthConfig,
  denyRequest,
  exchangeToken,
  getRequestInfo,
  protectedResourceMetadata,
  registerClient,
  revokeToken,
  startAuthorization,
} from "./mcp-oauth.service.js";
import { mongoMcpOAuthStore } from "./mcp-oauth.store.js";

const store = mongoMcpOAuthStore;
const config = defaultMcpOAuthConfig();

function noStore(res: Response): void {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Pragma", "no-cache");
}

function sendOAuthError(res: Response, error: unknown): void {
  noStore(res);
  if (error instanceof OAuthError) {
    res.status(error.status).json({ error: error.error, error_description: error.description });
    return;
  }
  console.error("[mcp-oauth] unexpected error", error);
  res.status(500).json({ error: "server_error", error_description: "Something went wrong" });
}

/** Root-level OAuth endpoints: /.well-known/* and /oauth/*. */
export const mcpOAuthRouter = Router();

const oauthRateLimit = rateLimit({
  windowMs: 60_000,
  max: env.NODE_ENV === "development" ? 1_000 : 30,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_req, res) => {
    noStore(res);
    res.status(429).json({ error: "slow_down", error_description: "Too many requests" });
  },
});

mcpOAuthRouter.get("/.well-known/oauth-authorization-server", (_req, res) => {
  res.json(authorizationServerMetadata(config));
});

// RFC 9728: clients look up metadata for the resource path they connect to.
mcpOAuthRouter.get(
  ["/.well-known/oauth-protected-resource", "/.well-known/oauth-protected-resource/mcp", "/.well-known/oauth-protected-resource/mcp/account"],
  (req, res) => {
    const suffix = req.path.replace("/.well-known/oauth-protected-resource", "");
    const resource = config.resources.find((value) => value.endsWith(suffix || "/mcp")) ?? config.resources[0];
    res.json(protectedResourceMetadata(config, resource));
  },
);

mcpOAuthRouter.post("/oauth/register", oauthRateLimit, async (req: Request, res: Response) => {
  try {
    const result = await registerClient(store, config, (req.body ?? {}) as Record<string, unknown>);
    noStore(res);
    res.status(201).json(result);
  } catch (error) {
    sendOAuthError(res, error);
  }
});

mcpOAuthRouter.get("/oauth/authorize", oauthRateLimit, async (req: Request, res: Response) => {
  try {
    const outcome = await startAuthorization(store, config, req.query as Record<string, unknown>);
    if (outcome.kind === "error") {
      res.status(outcome.status).type("text/plain").send(outcome.message);
      return;
    }
    res.redirect(302, outcome.url);
  } catch (error) {
    console.error("[mcp-oauth] authorize failed", error);
    res.status(500).type("text/plain").send("Something went wrong. Please try again from your AI app.");
  }
});

mcpOAuthRouter.post("/oauth/token", oauthRateLimit, async (req: Request, res: Response) => {
  try {
    const result = await exchangeToken(store, config, (req.body ?? {}) as Record<string, unknown>);
    noStore(res);
    res.json(result);
  } catch (error) {
    sendOAuthError(res, error);
  }
});

mcpOAuthRouter.post("/oauth/revoke", oauthRateLimit, async (req: Request, res: Response) => {
  try {
    await revokeToken(store, (req.body ?? {}) as Record<string, unknown>);
    noStore(res);
    res.status(200).json({});
  } catch (error) {
    sendOAuthError(res, error);
  }
});

function toAppError(error: unknown): unknown {
  return error instanceof OAuthError ? new AppError(error.description, error.status) : error;
}

/**
 * Website API for the /connect page, mounted at /api/v1/jobseekers/ai-connect
 * (the "/jobseekers" prefix makes the frontend attach the job seeker login).
 */
export const aiConnectApiRouter = Router();

aiConnectApiRouter.get(
  "/:requestId",
  asyncHandler(async (req: Request, res: Response) => {
    try {
      const app = await getRequestInfo(store, String(req.params.requestId ?? ""));
      sendSuccess(res, HTTP_STATUS.OK, { message: "Connect request found.", data: app });
    } catch (error) {
      throw toAppError(error);
    }
  }),
);

aiConnectApiRouter.post(
  "/:requestId/approve",
  asyncHandler(requireJobSeekerAuth),
  asyncHandler(async (req: Request, res: Response) => {
    try {
      const result = await approveRequest(store, config, String(req.params.requestId ?? ""), String(req.jobSeekerId));
      sendSuccess(res, HTTP_STATUS.OK, { message: "Connected.", data: result });
    } catch (error) {
      throw toAppError(error);
    }
  }),
);

aiConnectApiRouter.post(
  "/:requestId/deny",
  asyncHandler(async (req: Request, res: Response) => {
    try {
      const result = await denyRequest(store, config, String(req.params.requestId ?? ""));
      sendSuccess(res, HTTP_STATUS.OK, { message: "Not connected.", data: result });
    } catch (error) {
      throw toAppError(error);
    }
  }),
);

/** Disconnects every AI app from the logged-in job seeker's account. */
aiConnectApiRouter.post(
  "/me/disconnect-all",
  asyncHandler(requireJobSeekerAuth),
  asyncHandler(async (req: Request, res: Response) => {
    const count = await store.revokeGrantsForSeeker(String(req.jobSeekerId), new Date());
    sendSuccess(res, HTTP_STATUS.OK, { message: "AI apps disconnected.", data: { disconnected: count } });
  }),
);
