import {
  buildAllowedCorsOrigins,
  buildDevelopmentCorsPorts,
  isCorsOriginAllowed,
  isDevelopmentLanOriginAllowed,
} from "./utils/cors-origins.js";
import cors from "cors";
import cookieParser from "cookie-parser";
import express from "express";
import rateLimit from "express-rate-limit";
import helmet from "helmet";
import morgan from "morgan";
import path from "node:path";
import { env } from "./config/env.js";
import { getConnectedDatabaseName } from "./config/db.js";
import { isRuntimeShuttingDown } from "./config/runtime-ready.js";
import mongoose from "mongoose";
import { Redis } from "ioredis";
import { errorMiddleware } from "./middleware/error.middleware.js";
import { notFoundMiddleware } from "./middleware/notFound.middleware.js";
import { requestIdMiddleware } from "./middleware/request-id.middleware.js";
import {
  hasCloudinaryPublicUploadCredentials,
  resolveExistingCloudinaryDeliveryUrlForPublicUpload,
} from "./modules/storage/cloudinary-public-uploads.js";
import { isSensitiveUploadPublicPath } from "./modules/storage/private-file.service.js";
import apiRouter from "./routes/index.js";
import mcpRouter from "./modules/mcp/mcp.routes.js";
import { mcpOAuthRouter } from "./modules/mcp-oauth/mcp-oauth.routes.js";

const app = express();

// Required so express-rate-limit keys by real client IP behind reverse proxies.
app.set("trust proxy", 1);

app.use(requestIdMiddleware);

const corsExtraOrigins = env.CORS_ALLOWED_ORIGINS.split(",")
  .map((value) => value.trim())
  .filter(Boolean);

const allowedCorsOrigins = buildAllowedCorsOrigins({
  frontendUrl: env.FRONTEND_URL,
  adminUrl: env.ADMIN_URL,
  extraOrigins: corsExtraOrigins,
});

const developmentCorsPorts =
  env.NODE_ENV === "development"
    ? buildDevelopmentCorsPorts({
        frontendUrl: env.FRONTEND_URL,
        adminUrl: env.ADMIN_URL,
        extraOrigins: corsExtraOrigins,
      })
    : null;

// Authenticated API responses must not be served from HTTP cache (304),
// otherwise status/timestamp updates can appear stale in Employer Jobs.
app.set("etag", false);
app.use("/api/v1", (_req, res, next) => {
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
  res.setHeader("Pragma", "no-cache");
  next();
});

// cross-origin: required so browser frontends on another host can read API responses.
// same-origin (Helmet default) blocks credentialed cross-origin fetches even when CORS allows them.
app.use(
  helmet({
    crossOriginResourcePolicy: { policy: "cross-origin" },
  }),
);
app.use(
  cors({
    origin(origin, callback) {
      if (
        isCorsOriginAllowed(origin, allowedCorsOrigins) ||
        (developmentCorsPorts != null &&
          origin != null &&
          isDevelopmentLanOriginAllowed(origin, developmentCorsPorts))
      ) {
        callback(null, true);
        return;
      }

      callback(null, false);
    },
    credentials: true,
    methods: ["GET", "HEAD", "PUT", "PATCH", "POST", "DELETE", "OPTIONS"],
    allowedHeaders: [
      "Content-Type",
      "Authorization",
      "X-Request-Id",
      "Accept",
    ],
    maxAge: 86_400,
  }),
);
// Never write Meta hub.verify_token into access logs.
morgan.token("url", (req) => {
  const expressReq = req as express.Request;
  const raw = expressReq.originalUrl || expressReq.url || "";
  return raw.replace(/([?&]hub\.verify_token=)[^&]*/gi, "$1[REDACTED]");
});
app.use(morgan(env.NODE_ENV === "development" ? "dev" : "combined"));
app.use(
  express.json({
    limit: "2mb",
    verify(req, _res, buf) {
      if (
        req.url?.includes("/whatsapp/webhook")
      ) {
        // Meta payloads are small. Oversized bodies skip rawBody so HMAC fails closed.
        if (buf.length <= 256_000) {
          (req as Express.Request & { rawBody?: Buffer }).rawBody =
            Buffer.from(buf);
        }
      }
    },
  }),
);
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

/**
 * Public media under /uploads (employer logos, company assets, profile images).
 * Sensitive prefixes always 404 here — use authenticated download APIs instead.
 *
 * Disk is always checked first. Older records were stored locally, and those
 * files must keep loading after STORAGE_PROVIDER is switched to Cloudinary.
 * If the file is not on disk, redirect to Cloudinary only when a HEAD check
 * confirms the asset exists. Never redirect to a missing Cloudinary URL.
 */
app.use("/uploads", (req, res, next) => {
  if (isSensitiveUploadPublicPath(req.path)) {
    res.status(404).end();
    return;
  }
  next();
});

app.use(
  "/uploads",
  express.static(path.resolve(process.cwd(), env.UPLOAD_DIR), {
    etag: true,
    lastModified: true,
    fallthrough: true,
    setHeaders(res) {
      res.setHeader(
        "Cache-Control",
        "public, max-age=86400, stale-while-revalidate=604800",
      );
    },
  }),
);

app.use("/uploads", async (req, res, next) => {
  if (req.method !== "GET" && req.method !== "HEAD") {
    next();
    return;
  }

  if (!hasCloudinaryPublicUploadCredentials()) {
    res.status(404).end();
    return;
  }

  try {
    const deliveryUrl = await resolveExistingCloudinaryDeliveryUrlForPublicUpload(
      req.path,
    );
    if (!deliveryUrl) {
      res.status(404).end();
      return;
    }

    res.setHeader(
      "Cache-Control",
      "public, max-age=86400, stale-while-revalidate=604800",
    );
    res.redirect(302, deliveryUrl);
  } catch {
    res.status(404).end();
  }
});

/**
 * General API rate limit.
 * Auth OTP endpoints keep their own stricter dedicated limiters and are skipped
 * here so a busy dashboard cannot block legitimate login attempts.
 *
 * Development uses a much higher ceiling — Operations UI fans out many GETs
 * (list + analytics + badge poll + candidate photos). Production stays strict.
 */
const AUTH_OTP_PATH_SUFFIXES = [
  "/employers/login/send-otp",
  "/employers/login/resend-otp",
  "/employers/login/verify-otp",
  "/employers/register",
  "/jobseekers/login/send-otp",
  "/jobseekers/login/resend-otp",
  "/jobseekers/login/verify-otp",
  "/jobseekers/register",
  "/jobseekers/register/resend-otp",
  "/jobseekers/register/verify-otp",
  "/auth/workspace/refresh",
  "/auth/job-seeker/refresh",
  "/auth/workspace/logout",
  "/auth/job-seeker/logout",
] as const;

/** High-frequency authenticated GETs that should not burn the global budget. */
function isHighFrequencyOperationsRead(pathName: string): boolean {
  if (pathName.includes("/operations/registration-awareness/badges")) {
    return true;
  }
  if (
    pathName.includes("/operations/candidates/seekers/") &&
    pathName.endsWith("/photo")
  ) {
    return true;
  }
  return false;
}

const apiRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: env.NODE_ENV === "development" ? 5_000 : 200,
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => {
    const pathName = req.path;
    if (pathName === "/health" || pathName === "/api/v1/health") {
      return true;
    }
    if (pathName.includes("/whatsapp/webhook")) {
      return true;
    }
    if (isHighFrequencyOperationsRead(pathName)) {
      return true;
    }
    if (
      pathName.includes("/employers/") &&
      (pathName.endsWith("/otp/resend") || pathName.endsWith("/otp/verify"))
    ) {
      return true;
    }
    return AUTH_OTP_PATH_SUFFIXES.some(
      (suffix) =>
        pathName === suffix ||
        pathName === `/api/v1${suffix}` ||
        pathName.endsWith(suffix),
    );
  },
});

app.use("/api/v1", apiRateLimit);

// Public MCP server for AI assistants (read-only public job data).
if (env.MCP_ENABLED) {
  // OAuth endpoints (/.well-known/*, /oauth/*) so AI apps can connect a job seeker's account.
  app.use(mcpOAuthRouter);
  app.use("/mcp", mcpRouter);
}

app.get("/api/v1/health", (_req, res) => {
  res.json({
    success: true,
    message: "AsliJobs API is running",
    data: {
      status: "ok",
      uptimeSeconds: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
      environment: env.NODE_ENV,
      // Database name only — never credentials or full URI.
      database: getConnectedDatabaseName(),
    },
  });
});

/** Readiness: Mongo required; Redis ping when configured; reject while draining. */
app.get("/api/v1/health/ready", async (_req, res) => {
  if (isRuntimeShuttingDown()) {
    res.status(503).json({
      success: false,
      message: "Shutting down",
      data: { status: "draining" },
    });
    return;
  }

  const mongoOk = mongoose.connection.readyState === 1;
  let redisOk = true;
  if (env.REDIS_URL.trim()) {
    let client: Redis | null = null;
    try {
      client = new Redis(env.REDIS_URL, {
        maxRetriesPerRequest: 1,
        enableOfflineQueue: false,
        connectTimeout: 2_000,
        lazyConnect: true,
      });
      await client.connect();
      const pong = await client.ping();
      redisOk = pong === "PONG";
    } catch {
      redisOk = false;
    } finally {
      if (client) {
        try {
          await client.quit();
        } catch {
          client.disconnect();
        }
      }
    }
  }

  if (!mongoOk || !redisOk) {
    res.status(503).json({
      success: false,
      message: "Not ready",
      data: {
        status: "not_ready",
        mongo: mongoOk ? "up" : "down",
        redis: env.REDIS_URL.trim() ? (redisOk ? "up" : "down") : "not_configured",
      },
    });
    return;
  }

  res.json({
    success: true,
    message: "Ready",
    data: {
      status: "ready",
      mongo: "up",
      redis: env.REDIS_URL.trim() ? "up" : "not_configured",
      websiteKnowledge: {
        autoSyncEnabled: env.WEBSITE_KNOWLEDGE_AUTO_SYNC_ENABLED,
        crawlEnabled: env.WEBSITE_KNOWLEDGE_CRAWL_ENABLED,
        semanticEnabled: env.WEBSITE_KNOWLEDGE_SEMANTIC_ENABLED,
      },
    },
  });
});

app.use("/api/v1", apiRouter);

app.use(notFoundMiddleware);
app.use(errorMiddleware);

export default app;
