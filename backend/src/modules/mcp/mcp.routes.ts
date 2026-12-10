import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { Router, type NextFunction, type Request, type Response } from "express";
import { createHash } from "node:crypto";
import rateLimit, { ipKeyGenerator } from "express-rate-limit";
import { env } from "../../config/env.js";
import { buildAllowedCorsOrigins, isCorsOriginAllowed } from "../../utils/cors-origins.js";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { JobSeekerModel } from "../job-seekers/job-seeker.model.js";
import { normalizeJobSeekerAccountStatus } from "../job-seekers/job-seeker-account-status.js";
import {
  defaultMcpOAuthConfig,
  protectedResourceMetadataUrl,
  verifyAccessToken,
} from "../mcp-oauth/mcp-oauth.service.js";
import { mongoMcpOAuthStore } from "../mcp-oauth/mcp-oauth.store.js";
import { createAsliJobsMcpServer, defaultMcpPublicDeps } from "./mcp-public.server.js";
import { defaultMcpSeekerDeps } from "./mcp-seeker.tools.js";

/**
 * Public MCP endpoint (Streamable HTTP, stateless): a fresh server and
 * transport per request, so restarts and redeploys never break a client.
 */

const allowedOrigins = buildAllowedCorsOrigins({
  frontendUrl: env.FRONTEND_URL,
  adminUrl: env.ADMIN_URL,
  extraOrigins: [env.CORS_ALLOWED_ORIGINS, env.MCP_ALLOWED_ORIGINS]
    .join(",")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean),
});

function jsonRpcError(res: Response, status: number, message: string): void {
  res.status(status).json({ jsonrpc: "2.0", error: { code: -32000, message }, id: null });
}

export type McpRouterOptions = {
  /** Bearer token → logged-in job seeker, or null when invalid/expired/revoked. */
  resolveJobSeeker: (token: string) => Promise<string | null>;
  /** Builds the MCP server for one request. */
  createServer: (jobSeekerId: string | null) => McpServer;
  resourceMetadataUrl: string;
};

function defaultRouterOptions(): McpRouterOptions {
  const oauthConfig = defaultMcpOAuthConfig();
  const publicDeps = defaultMcpPublicDeps();
  const seekerDeps = defaultMcpSeekerDeps();
  const resourceMetadataUrl = protectedResourceMetadataUrl(oauthConfig);
  return {
    resourceMetadataUrl,
    resolveJobSeeker: async (token) => {
      const verified = await verifyAccessToken(mongoMcpOAuthStore, oauthConfig, token);
      if (!verified) return null;
      // Same rules as the website login: active and WhatsApp-verified only.
      const seeker = await JobSeekerModel.findById(verified.jobSeekerId, {
        accountStatus: 1,
        isWhatsappVerified: 1,
      }).lean<{ accountStatus?: string; isWhatsappVerified?: boolean }>();
      if (!seeker || !seeker.isWhatsappVerified) return null;
      return normalizeJobSeekerAccountStatus(seeker.accountStatus) === "active" ? verified.jobSeekerId : null;
    },
    createServer: (jobSeekerId) =>
      createAsliJobsMcpServer(publicDeps, {
        deps: seekerDeps,
        frontendUrl: publicDeps.frontendUrl,
        jobSeekerId,
        resourceMetadataUrl,
      }),
  };
}

function readBearer(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header) return null;
  const match = /^Bearer\s+(\S+)$/i.exec(header.trim());
  return match?.[1] ?? null;
}

export function createMcpRouter(options: McpRouterOptions): Router {
  const router = Router();

  router.use((req: Request, res: Response, next: NextFunction) => {
    // DNS-rebinding protection: browsers send Origin; server-side AI clients don't.
    if (!isCorsOriginAllowed(req.headers.origin, allowedOrigins)) {
      jsonRpcError(res, 403, "Origin not allowed");
      return;
    }
    next();
  });

  router.use(
    rateLimit({
      windowMs: 60_000,
      max: env.NODE_ENV === "development" ? 5_000 : env.MCP_RATE_LIMIT_PER_MIN,
      // ChatGPT and Claude call from a few shared server IPs, so a per-IP limit
      // would be one budget for all their users. Connected users get their own
      // budget per token; anonymous calls fall back to the IP. Forged tokens
      // gain nothing: they are rejected with 401 before any tool runs.
      keyGenerator: (req) => {
        const token = readBearer(req);
        return token
          ? `t:${createHash("sha256").update(token).digest("base64url")}`
          : `ip:${ipKeyGenerator(req.ip ?? "")}`;
      },
      standardHeaders: true,
      legacyHeaders: false,
      handler: (_req, res) => jsonRpcError(res, 429, "Too many requests. Please wait a minute and try again."),
    }),
  );

  const unauthorized = (res: Response, error?: "invalid_token") => {
    res.setHeader(
      "WWW-Authenticate",
      `Bearer resource_metadata="${options.resourceMetadataUrl}"${error ? `, error="${error}"` : ""}, scope="jobs"`,
    );
    jsonRpcError(res, 401, "Connect your AsliJobs account to continue.");
  };

  const handle = (requireLogin: boolean) => async (req: Request, res: Response) => {
    const token = readBearer(req);
    let jobSeekerId: string | null = null;
    if (token) {
      try {
        jobSeekerId = await options.resolveJobSeeker(token);
      } catch (error) {
        console.error("[mcp] token check failed", error);
      }
      // A token that no longer works must be refreshed or reconnected.
      if (!jobSeekerId) {
        unauthorized(res, "invalid_token");
        return;
      }
    } else if (requireLogin) {
      unauthorized(res);
      return;
    }

    const server = options.createServer(jobSeekerId);
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    res.on("close", () => {
      void transport.close();
      void server.close();
    });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (error) {
      console.error("[mcp] request failed", error);
      if (!res.headersSent) {
        jsonRpcError(res, 500, "Internal server error");
      }
    }
  };

  // /mcp: anyone can search; account tools ask the AI app to connect (ChatGPT).
  router.post("/", handle(false));
  // /mcp/account: login required up front, so the AI app connects when it is added (Claude).
  router.post("/account", handle(true));

  // Stateless server: no server-initiated streams or sessions to delete.
  router.all(["/", "/account"], (_req: Request, res: Response) => {
    res.setHeader("Allow", "POST");
    jsonRpcError(res, 405, "Method not allowed. Use POST.");
  });

  return router;
}

let defaultRouter: Router | null = null;

/** Lazily built so importing this module never touches the database config. */
const mcpRouter: Router = Router();
mcpRouter.use((req, res, next) => {
  defaultRouter ??= createMcpRouter(defaultRouterOptions());
  defaultRouter(req, res, next);
});

export default mcpRouter;
