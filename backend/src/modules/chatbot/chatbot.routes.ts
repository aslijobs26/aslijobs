import { Router, type NextFunction, type Request, type Response } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { env } from "../../config/env.js";
import { HTTP_STATUS } from "../../constants/http-status.js";
import { AppError } from "../../middleware/error.middleware.js";
import { validate } from "../../middleware/validate.middleware.js";
import { sendSuccess } from "../../utils/api-response.js";
import { asyncHandler } from "../../utils/async-handler.js";
import { jwtService } from "../auth/jwt.service.js";
import { EmployerModel } from "../employers/employer.model.js";
import { JobSeekerModel } from "../job-seekers/job-seeker.model.js";
import { isJobSeekerAccountActive } from "../job-seekers/job-seeker-account-status.js";
import { defaultMcpPublicDeps } from "../mcp/mcp-public.server.js";
import { defaultMcpSeekerDeps } from "../mcp/mcp-seeker.tools.js";
import { loadChatbotConfig } from "./chatbot-config.service.js";
import { defaultEmployerToolDeps } from "./chatbot-tools.js";
import { CHATBOT_LANGUAGES, chatbotService } from "./chatbot.service.js";

export const chatMessageBodySchema = z.object({
  messages: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().trim().min(1).max(4_000),
      }),
    )
    .min(1)
    .max(40)
    .refine((messages) => messages[messages.length - 1]?.role === "user", "The last message must be from the user.")
    .refine((messages) => (messages[messages.length - 1]?.content.length ?? 0) <= 1_000, "Message is too long (max 1000 characters)."),
  language: z.enum(CHATBOT_LANGUAGES).optional().default("en"),
});

type ChatPrincipal = { jobSeekerId: string | null; employerId: string | null };

function bearer(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || Array.isArray(header)) return null;
  return /^Bearer\s+(\S+)/i.exec(header.trim())?.[1] ?? null;
}

/**
 * Who is chatting. No token → anonymous. A valid job seeker token → seeker.
 * A valid employer *owner* token → employer (team members chat as visitors,
 * since their workspace permissions vary). A token that verifies as neither
 * (usually expired) → 401 so the website refreshes it and retries.
 */
async function resolvePrincipal(req: Request): Promise<ChatPrincipal> {
  const token = bearer(req);
  const anonymous = { jobSeekerId: null, employerId: null };
  if (!token) return anonymous;
  try {
    const payload = jwtService.verifyJobSeekerAccessToken(token);
    const seeker = await JobSeekerModel.findById(payload.sub).select("_id accountStatus isWhatsappVerified").lean();
    if (seeker && seeker.isWhatsappVerified && isJobSeekerAccountActive(seeker.accountStatus)) {
      return { jobSeekerId: seeker._id.toString(), employerId: null };
    }
    return anonymous;
  } catch {
    // not a job seeker token
  }
  try {
    const payload = jwtService.verifyWorkspaceAccessToken(token);
    if (payload.role !== "employer") return anonymous;
    const employer = await EmployerModel.findById(payload.sub).select("_id").lean();
    return employer ? { jobSeekerId: null, employerId: employer._id.toString() } : anonymous;
  } catch {
    throw new AppError("Unauthorized", HTTP_STATUS.UNAUTHORIZED);
  }
}

const chatLimiter = rateLimit({
  windowMs: 60_000,
  max: env.NODE_ENV === "development" ? 1_000 : env.CHATBOT_RATE_LIMIT_PER_MIN,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_req: Request, _res: Response, next: NextFunction) =>
    next(new AppError("Too many messages. Please wait a minute.", HTTP_STATUS.TOO_MANY_REQUESTS)),
});

export const chatbotRouter = Router();

/** Lets the website show or hide the chat button. */
chatbotRouter.get(
  "/status",
  asyncHandler(async (_req: Request, res: Response) => {
    const { settings, providers } = await loadChatbotConfig();
    const usable = providers.some((provider) => provider.enabled && (!provider.requiresApiKey || !!provider.apiKey));
    res.setHeader("Cache-Control", "public, max-age=60");
    sendSuccess(res, HTTP_STATUS.OK, { data: { enabled: settings.enabled && usable } });
  }),
);

chatbotRouter.post(
  "/message",
  chatLimiter,
  validate(chatMessageBodySchema, "body"),
  asyncHandler(async (req: Request, res: Response) => {
    const body = chatMessageBodySchema.parse(req.body);
    const principal = await resolvePrincipal(req);
    const frontendUrl = env.FRONTEND_URL;
    const reply = await chatbotService().chat({
      messages: body.messages,
      language: body.language,
      clientIp: req.ip ?? "unknown",
      tools: {
        frontendUrl,
        publicDeps: defaultMcpPublicDeps(),
        seeker: principal.jobSeekerId
          ? { deps: defaultMcpSeekerDeps(), frontendUrl, jobSeekerId: principal.jobSeekerId }
          : null,
        employer: principal.employerId
          ? { deps: defaultEmployerToolDeps(), frontendUrl, employerId: principal.employerId }
          : null,
      },
    });
    res.setHeader("Cache-Control", "no-store");
    sendSuccess(res, HTTP_STATUS.OK, { data: reply });
  }),
);

export default chatbotRouter;
