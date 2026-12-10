import { z } from "zod";
import { JOB_STATUSES } from "../../constants/job.constants.js";
import { jobService } from "../jobs/job.service.js";
import { listEmployerJobsQuerySchema } from "../jobs/job.validation.js";
import { defineTool, type AsliJobsTool } from "../mcp/aslijobs-tool.js";
import { PUBLIC_TOOLS } from "../mcp/aslijobs-public.tools.js";
import type { McpPublicDeps } from "../mcp/mcp-public.server.js";
import { publicJobUrl } from "../mcp/mcp-public.presenter.js";
import { SEEKER_TOOLS, type SeekerToolContext } from "../mcp/mcp-seeker.tools.js";
import { READ_ONLY } from "../mcp/mcp.result.js";
import type { ChatbotAudience } from "./chatbot.models.js";
import type { LlmToolSpec } from "./chatbot-llm.client.js";

type Row = Record<string, unknown>;

/* ------------------------------------------------------------------ */
/* Employer (account owner) tools: read-only in v1                     */
/* ------------------------------------------------------------------ */

export type EmployerToolDeps = {
  listJobs: (employerId: string, query: ReturnType<typeof listEmployerJobsQuerySchema.parse>) => Promise<{
    jobs: Row[];
    pagination: Row;
    counts: Row;
  }>;
  stats: (employerId: string) => Promise<{ stats: Row; recentJobs: Row[] }>;
};

export function defaultEmployerToolDeps(): EmployerToolDeps {
  return {
    listJobs: async (employerId, query) =>
      (await jobService.listEmployerJobs(employerId, query)) as unknown as Awaited<ReturnType<EmployerToolDeps["listJobs"]>>,
    stats: async (employerId) =>
      (await jobService.getEmployerJobStats(employerId)) as unknown as Awaited<ReturnType<EmployerToolDeps["stats"]>>,
  };
}

export type EmployerToolContext = { deps: EmployerToolDeps; frontendUrl: string; employerId: string };

function str(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function num(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

/** Allow-list: what the assistant may say about one of the employer's jobs. */
export function presentEmployerJob(row: Row, frontendUrl: string) {
  const site = frontendUrl.replace(/\/+$/, "");
  const jobId = str(row.jobId);
  const status = str(row.status);
  return {
    jobId,
    title: str(row.jobTitle),
    status,
    location: [str(row.cityName) || str(row.city), str(row.stateName) || str(row.state)].filter(Boolean).join(", "),
    vacancies: num(row.vacancies),
    applications: num(row.applications),
    shortlisted: num(row.shortlisted),
    interviews: num(row.interviews),
    hired: num(row.hired),
    views: num(row.views),
    publishedOn: str(row.publishedAt).slice(0, 10) || null,
    ...(status === "rejected" && str(row.rejectionReason) ? { rejectionReason: str(row.rejectionReason) } : {}),
    manageUrl: str(row.id) ? `${site}/employer/jobs/${str(row.id)}` : `${site}/employer/jobs`,
    ...(status === "active" && jobId ? { publicUrl: publicJobUrl(frontendUrl, jobId) } : {}),
  };
}

export const EMPLOYER_TOOLS: AsliJobsTool<EmployerToolContext>[] = [
  defineTool({
    name: "my_jobs",
    title: "My posted jobs",
    description:
      "Jobs this employer has posted on AsliJobs with status (active, paused, closed, draft, under review…) and counts of " +
      "applications, shortlisted, interviews, hires and views. Filter by status or search by title.",
    inputShape: {
      status: z.enum(JOB_STATUSES).optional(),
      search: z.string().trim().max(100).optional().describe("Words from the job title"),
      page: z.number().int().min(1).max(50).optional(),
      limit: z.number().int().min(1).max(20).optional(),
    },
    annotations: { title: "My jobs", ...READ_ONLY },
    handler: async (args, ctx: EmployerToolContext) => {
      const query = listEmployerJobsQuerySchema.parse({
        status: args.status,
        search: args.search ?? "",
        page: args.page ?? 1,
        limit: args.limit ?? 10,
      });
      const result = await ctx.deps.listJobs(ctx.employerId, query);
      return {
        page: num(result.pagination.page) || 1,
        totalPages: num(result.pagination.totalPages) || 1,
        total: num(result.pagination.total),
        countsByStatus: result.counts,
        jobs: result.jobs.map((row) => presentEmployerJob(row, ctx.frontendUrl)),
        postJobUrl: `${ctx.frontendUrl.replace(/\/+$/, "")}/post-job`,
      };
    },
  }),

  defineTool({
    name: "my_job_stats",
    title: "Hiring summary",
    description:
      "This employer's hiring summary on AsliJobs: active jobs, total applications, shortlisted, interviews, hires, " +
      "job views, jobs by status and the 5 most recent jobs.",
    inputShape: {},
    annotations: { title: "Hiring summary", ...READ_ONLY },
    handler: async (_args, ctx: EmployerToolContext) => {
      const result = await ctx.deps.stats(ctx.employerId);
      const stats = result.stats;
      return {
        activeJobs: num(stats.activeJobs),
        totalJobs: num(stats.totalJobs),
        applications: num(stats.applications),
        shortlisted: num(stats.shortlisted),
        interviews: num(stats.interviews),
        hired: num(stats.hired),
        views: num(stats.views),
        countsByStatus: stats.countsByStatus ?? {},
        recentJobs: result.recentJobs.map((row) => presentEmployerJob(row, ctx.frontendUrl)),
        dashboardUrl: `${ctx.frontendUrl.replace(/\/+$/, "")}/employer/dashboard`,
      };
    },
  }),
];

/* ------------------------------------------------------------------ */
/* Registry for one chat request                                       */
/* ------------------------------------------------------------------ */

export type ChatbotToolContext = {
  frontendUrl: string;
  publicDeps: McpPublicDeps;
  seeker: SeekerToolContext | null;
  employer: EmployerToolContext | null;
};

export type ChatbotTool = {
  name: string;
  spec: LlmToolSpec;
  /** Tool results contain the logged-in user's own data. */
  personal: boolean;
  /** Never run by the model: the user confirms it in the chat UI. */
  needsConfirmation: boolean;
  schema: z.ZodObject<z.ZodRawShape>;
  run: (args: Record<string, unknown>) => Promise<Record<string, unknown>>;
};

/** Writes the model may run directly (low-risk, reversible). Everything else that writes needs a tap to confirm. */
const CONFIRM_TOOLS = new Set(["apply_to_job"]);

/** JSON Schema for tool parameters, trimmed to what every OpenAI-compatible provider accepts. */
export function toToolParameters(shape: z.ZodRawShape): Record<string, unknown> {
  const schema = z.toJSONSchema(z.object(shape), { io: "input", unrepresentable: "any" }) as Record<string, unknown>;
  const clean = (node: unknown): unknown => {
    if (Array.isArray(node)) return node.map(clean);
    if (!node || typeof node !== "object") return node;
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(node)) {
      if (key === "$schema" || key === "additionalProperties" || key === "~standard") continue;
      out[key] = clean(value);
    }
    return out;
  };
  const result = clean(schema) as Record<string, unknown>;
  if (!result.properties) result.properties = {};
  return result;
}

function wrap<Ctx>(tool: AsliJobsTool<Ctx>, ctx: Ctx, personal: boolean): ChatbotTool {
  const schema = z.object(tool.inputShape);
  return {
    name: tool.name,
    spec: {
      type: "function",
      function: { name: tool.name, description: tool.description, parameters: toToolParameters(tool.inputShape) },
    },
    personal,
    needsConfirmation: CONFIRM_TOOLS.has(tool.name),
    schema,
    run: (args) => tool.handler(schema.parse(args) as Record<string, unknown>, ctx),
  };
}

export function audienceOf(ctx: Pick<ChatbotToolContext, "seeker" | "employer">): ChatbotAudience {
  if (ctx.seeker) return "seeker";
  if (ctx.employer) return "employer";
  return "anonymous";
}

/** Tools for this caller only: anonymous → public; seeker → public + seeker; employer → public + employer. */
export function buildChatbotTools(ctx: ChatbotToolContext): ChatbotTool[] {
  const tools = PUBLIC_TOOLS.map((tool) => wrap(tool, ctx.publicDeps, false));
  if (ctx.seeker) tools.push(...SEEKER_TOOLS.map((tool) => wrap(tool, ctx.seeker!, true)));
  if (ctx.employer) tools.push(...EMPLOYER_TOOLS.map((tool) => wrap(tool, ctx.employer!, true)));
  return tools;
}
