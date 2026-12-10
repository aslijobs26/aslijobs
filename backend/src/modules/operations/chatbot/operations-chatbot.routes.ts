import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { HTTP_STATUS } from "../../../constants/http-status.js";
import { AppError } from "../../../middleware/error.middleware.js";
import {
  requireFineOrCoarsePermission,
  requireOperationsAuth,
} from "../../../middleware/operations-auth.middleware.js";
import { validate } from "../../../middleware/validate.middleware.js";
import { sendSuccess } from "../../../utils/api-response.js";
import { asyncHandler } from "../../../utils/async-handler.js";
import { CHATBOT_ROUTING_MODES } from "../../chatbot/chatbot.models.js";
import {
  createChatbotProvider,
  deleteChatbotProvider,
  getChatbotProvider,
  loadChatbotConfig,
  reorderChatbotProviders,
  updateChatbotProvider,
  updateChatbotSettings,
  type RuntimeProvider,
} from "../../chatbot/chatbot-config.service.js";
import { CHATBOT_PROVIDER_PRESETS } from "../../chatbot/chatbot-provider-presets.js";
import { quotaShareUsed, routeProviders } from "../../chatbot/chatbot-router.js";
import { chatbotStateStore } from "../../chatbot/chatbot-state.js";
import { createUsageTracker, type ProviderHealth, type ProviderUsage } from "../../chatbot/chatbot-usage.js";
import { chatbotService } from "../../chatbot/chatbot.service.js";

/**
 * Dashboard API for the website chatbot (AI Assistant → AI Chatbot).
 * Same permissions as the Website Knowledge page: view to read, create to change.
 * Provider API keys are write-only: responses carry a masked hint, never the key.
 */

const limitsSchema = z
  .object({
    rpm: z.number().int().min(0).max(1_000_000),
    rpd: z.number().int().min(0).max(100_000_000),
    tpd: z.number().int().min(0).max(10_000_000_000),
  })
  .partial();

const settingsBodySchema = z
  .object({
    enabled: z.boolean(),
    routingMode: z.enum(CHATBOT_ROUTING_MODES),
    pinnedProviderId: z.string().trim().max(64),
    pinnedFallback: z.boolean(),
    quotaThreshold: z.number().min(0.5).max(1),
    dailyCaps: z
      .object({
        anonymous: z.number().int().min(0).max(10_000),
        seeker: z.number().int().min(0).max(10_000),
        employer: z.number().int().min(0).max(10_000),
      })
      .partial(),
    maxToolRounds: z.number().int().min(1).max(8),
    requestTimeoutMs: z.number().int().min(3_000).max(60_000),
  })
  .partial();

const providerCreateSchema = z.object({
  presetKey: z.string().trim().min(1).max(40),
  label: z.string().trim().max(80).optional(),
  enabled: z.boolean().optional(),
  baseUrl: z.string().trim().max(500).optional(),
  model: z.string().trim().max(200).optional(),
  apiKey: z.string().trim().max(1_000).optional(),
  priority: z.number().int().min(0).max(100_000).optional(),
  limits: limitsSchema.optional(),
  allowPersonalData: z.boolean().optional(),
  mayTrainOnData: z.boolean().optional(),
  notes: z.string().trim().max(500).optional(),
});

const providerUpdateSchema = providerCreateSchema.omit({ presetKey: true }).extend({
  clearApiKey: z.boolean().optional(),
});

const reorderSchema = z.object({ ids: z.array(z.string().trim().min(1).max(64)).max(100) });

const usageQuerySchema = z.object({ days: z.coerce.number().int().min(1).max(7).optional().default(7) });

function actorId(req: Request): string {
  const id = req.operationsUserId?.trim();
  if (!id) throw new AppError("Unauthorized.", HTTP_STATUS.UNAUTHORIZED);
  return id;
}

function paramId(req: Request): string {
  const id = req.params.id;
  return typeof id === "string" ? id : "";
}

const tracker = () => createUsageTracker(chatbotStateStore());

function presentProvider(provider: RuntimeProvider, usage: ProviderUsage, health: ProviderHealth) {
  return {
    id: provider.id,
    presetKey: provider.presetKey,
    label: provider.label,
    enabled: provider.enabled,
    baseUrl: provider.baseUrl,
    model: provider.model,
    hasApiKey: !!provider.apiKey,
    apiKeyHint: provider.apiKeyHint,
    requiresApiKey: provider.requiresApiKey,
    priority: provider.priority,
    limits: provider.limits,
    mayTrainOnData: provider.mayTrainOnData,
    allowPersonalData: provider.allowPersonalData,
    notes: provider.notes,
    usage,
    quotaUsed: Math.round(quotaShareUsed(provider.limits, usage) * 1000) / 1000,
    health,
  };
}

async function providersView() {
  const { settings, providers } = await loadChatbotConfig({ fresh: true });
  const usageTracker = tracker();
  const usage = new Map<string, ProviderUsage>();
  const health = new Map<string, ProviderHealth>();
  await Promise.all(
    providers.map(async (provider) => {
      usage.set(provider.id, await usageTracker.usage(provider.id));
      health.set(provider.id, await usageTracker.health(provider.id));
    }),
  );
  const routable = providers.map((provider) => ({ ...provider, hasApiKey: !!provider.apiKey }));
  const preview = (carriesPersonalData: boolean) =>
    routeProviders({ providers: routable, settings, usage, health, carriesPersonalData, roundRobinCounter: 0 });
  return {
    settings,
    providers: providers.map((provider) => presentProvider(provider, usage.get(provider.id)!, health.get(provider.id)!)),
    // What the next request would try, in order, and why others are skipped.
    routing: { visitors: preview(false), loggedIn: preview(true) },
  };
}

export const operationsChatbotRouter = Router();

operationsChatbotRouter.use(asyncHandler(requireOperationsAuth));

const canView = requireFineOrCoarsePermission("whatsapp.view", "whatsapp", "read");
const canManage = requireFineOrCoarsePermission("whatsapp.create", "whatsapp", "create");

operationsChatbotRouter.get(
  "/presets",
  canView,
  asyncHandler(async (_req: Request, res: Response) => {
    sendSuccess(res, HTTP_STATUS.OK, { data: { presets: CHATBOT_PROVIDER_PRESETS } });
  }),
);

operationsChatbotRouter.get(
  "/overview",
  canView,
  asyncHandler(async (_req: Request, res: Response) => {
    sendSuccess(res, HTTP_STATUS.OK, { data: await providersView() });
  }),
);

operationsChatbotRouter.put(
  "/config",
  canManage,
  validate(settingsBodySchema, "body"),
  asyncHandler(async (req: Request, res: Response) => {
    const settings = await updateChatbotSettings(settingsBodySchema.parse(req.body), actorId(req));
    sendSuccess(res, HTTP_STATUS.OK, { message: "Chatbot settings saved.", data: { settings } });
  }),
);

operationsChatbotRouter.post(
  "/providers",
  canManage,
  validate(providerCreateSchema, "body"),
  asyncHandler(async (req: Request, res: Response) => {
    const provider = await createChatbotProvider(providerCreateSchema.parse(req.body), actorId(req));
    sendSuccess(res, HTTP_STATUS.CREATED, { message: "Provider added.", data: { id: provider.id } });
  }),
);

operationsChatbotRouter.put(
  "/providers/order",
  canManage,
  validate(reorderSchema, "body"),
  asyncHandler(async (req: Request, res: Response) => {
    await reorderChatbotProviders(reorderSchema.parse(req.body).ids, actorId(req));
    sendSuccess(res, HTTP_STATUS.OK, { message: "Order saved." });
  }),
);

operationsChatbotRouter.patch(
  "/providers/:id",
  canManage,
  validate(providerUpdateSchema, "body"),
  asyncHandler(async (req: Request, res: Response) => {
    const id = paramId(req);
    const body = providerUpdateSchema.parse(req.body);
    await updateChatbotProvider(id, body, actorId(req));
    // A new key or URL deserves a fresh start.
    if (body.apiKey || body.clearApiKey || body.baseUrl || body.model) await tracker().resetHealth(id);
    sendSuccess(res, HTTP_STATUS.OK, { message: "Provider saved." });
  }),
);

operationsChatbotRouter.delete(
  "/providers/:id",
  canManage,
  asyncHandler(async (req: Request, res: Response) => {
    await deleteChatbotProvider(paramId(req));
    sendSuccess(res, HTTP_STATUS.OK, { message: "Provider removed." });
  }),
);

operationsChatbotRouter.post(
  "/providers/:id/test",
  canManage,
  asyncHandler(async (req: Request, res: Response) => {
    const provider = await getChatbotProvider(paramId(req));
    if (provider.requiresApiKey && !provider.apiKey) {
      throw new AppError("Add an API key first.", HTTP_STATUS.BAD_REQUEST);
    }
    const { settings } = await loadChatbotConfig();
    const result = await chatbotService().testProvider(provider, settings.requestTimeoutMs);
    sendSuccess(res, HTTP_STATUS.OK, { data: result });
  }),
);

operationsChatbotRouter.post(
  "/providers/:id/reset-health",
  canManage,
  asyncHandler(async (req: Request, res: Response) => {
    const provider = await getChatbotProvider(paramId(req));
    await tracker().resetHealth(provider.id);
    sendSuccess(res, HTTP_STATUS.OK, { message: "Provider status reset." });
  }),
);

operationsChatbotRouter.get(
  "/usage",
  canView,
  validate(usageQuerySchema, "query"),
  asyncHandler(async (req: Request, res: Response) => {
    const { days } = usageQuerySchema.parse(req.query);
    const { providers } = await loadChatbotConfig();
    const usageTracker = tracker();
    const series = await Promise.all(
      providers.map(async (provider) => ({
        id: provider.id,
        label: provider.label,
        days: await usageTracker.history(provider.id, days),
      })),
    );
    sendSuccess(res, HTTP_STATUS.OK, { data: { series } });
  }),
);

export default operationsChatbotRouter;
