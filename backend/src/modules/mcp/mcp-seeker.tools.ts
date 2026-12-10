import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { APPLICATION_STATUSES } from "../applications/application.constants.js";
import { applicationService } from "../applications/application.service.js";
import { listSeekerApplicationsQuerySchema } from "../applications/application.validation.js";
import { savedJobService } from "../saved-jobs/saved-job.service.js";
import { listSavedJobsQuerySchema } from "../saved-jobs/saved-job.validation.js";
import { publicJobIdParamsSchema } from "../jobs/job.validation.js";
import { JobSeekerModel } from "../job-seekers/job-seeker.model.js";
import { assertJobSeekerAccountActive } from "../job-seekers/job-seeker-account-status.js";
import { evaluateJobSeekerProfileCompletion } from "../job-seekers/job-seeker-profile-completion.js";
import { publicJobUrl, truncateText } from "./mcp-public.presenter.js";
import { AppError } from "../../middleware/error.middleware.js";
import { HTTP_STATUS } from "../../constants/http-status.js";
import { ACCOUNT_TOOL_META, READ_ONLY, ok, run } from "./mcp.result.js";
import { defineTool, type AsliJobsTool } from "./aslijobs-tool.js";

/**
 * Job seeker account tools. They call the same services as the website, as
 * the logged-in job seeker, so every website rule (eligibility, duplicates,
 * profile and resume checks) applies unchanged.
 */

type Row = Record<string, unknown>;

export type McpSeekerDeps = {
  applyToJob: (jobSeekerId: string, publicJobId: string, resumeSource?: "generated" | "uploaded") => Promise<{ application: Row }>;
  listApplications: (
    jobSeekerId: string,
    input: { status?: (typeof APPLICATION_STATUSES)[number]; page: number; limit: number },
  ) => Promise<{ applications: Row[]; pagination: Row }>;
  saveJob: (jobSeekerId: string, publicJobId: string) => Promise<unknown>;
  removeSavedJob: (jobSeekerId: string, publicJobId: string) => Promise<{ removed: boolean }>;
  listSavedJobs: (jobSeekerId: string, input: { page: number; limit: number }) => Promise<{ jobs: Row[]; pagination: Row }>;
  /** The job seeker's own profile document (raw); presentProfile picks what the AI may see. */
  getProfile: (jobSeekerId: string) => Promise<Row>;
};

export function defaultMcpSeekerDeps(): McpSeekerDeps {
  return {
    applyToJob: async (jobSeekerId, publicJobId, resumeSource) =>
      (await applicationService.applyToJob({ jobSeekerId, publicJobId, resumeSource })) as unknown as { application: Row },
    listApplications: async (jobSeekerId, input) => {
      const query = listSeekerApplicationsQuerySchema.parse({
        status: input.status,
        page: input.page,
        limit: input.limit,
      });
      return (await applicationService.listForSeeker({ jobSeekerId, ...query })) as unknown as {
        applications: Row[];
        pagination: Row;
      };
    },
    saveJob: (jobSeekerId, publicJobId) => savedJobService.saveJob({ jobSeekerId, publicJobId }),
    removeSavedJob: (jobSeekerId, publicJobId) => savedJobService.removeJob({ jobSeekerId, publicJobId }),
    listSavedJobs: async (jobSeekerId, input) => {
      const query = listSavedJobsQuerySchema.parse({ page: input.page, limit: input.limit });
      return (await savedJobService.list({ jobSeekerId, ...query })) as unknown as { jobs: Row[]; pagination: Row };
    },
    getProfile: async (jobSeekerId) => {
      const seeker = await JobSeekerModel.findById(jobSeekerId).lean();
      if (!seeker) throw new AppError("Unauthorized", HTTP_STATUS.UNAUTHORIZED);
      assertJobSeekerAccountActive(seeker.accountStatus);
      return seeker as unknown as Row;
    },
  };
}

export type SeekerToolsOptions = {
  deps: McpSeekerDeps;
  frontendUrl: string;
  /** Logged-in job seeker, or null when the request has no valid login. */
  jobSeekerId: string | null;
  /** Protected resource metadata URL, used to ask the AI app to connect. */
  resourceMetadataUrl: string;
};

const STATUS_LABELS: Record<string, string> = {
  submitted: "Applied",
  viewed: "Seen by employer",
  under_review: "Under review",
  shortlisted: "Shortlisted",
  interview_scheduled: "Interview scheduled",
  interview_completed: "Interview done",
  offer_sent: "Offer received",
  selected: "Selected",
  joined: "Joined",
  did_not_join: "Did not join",
  rejected: "Not selected",
  withdrawn: "Withdrawn",
};

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function presentApplication(row: Row, frontendUrl: string) {
  const jobId = text(row.publicJobId);
  const status = text(row.status);
  return {
    jobId,
    title: text(row.jobTitle),
    company: text(row.companyName),
    location: text(row.location),
    salary: text(row.salaryLabel) || null,
    status: STATUS_LABELS[status] ?? status,
    appliedOn: text(row.appliedAt).slice(0, 10) || null,
    interview: text(row.interviewDate)
      ? { date: text(row.interviewDate).slice(0, 10), time: text(row.interviewTime) || null }
      : null,
    url: publicJobUrl(frontendUrl, jobId),
  };
}

function presentSavedJob(row: Row, frontendUrl: string) {
  const jobId = text(row.publicJobId);
  return {
    jobId,
    title: text(row.jobTitle),
    company: text(row.companyName),
    location: text(row.location) || [text(row.cityName), text(row.stateName)].filter(Boolean).join(", "),
    salary: text(row.salaryLabel) || null,
    alreadyApplied: row.isApplied === true,
    url: publicJobUrl(frontendUrl, jobId),
  };
}

function list(value: unknown): Row[] {
  return Array.isArray(value) ? value.filter((item): item is Row => !!item && typeof item === "object") : [];
}

function words(value: unknown): string[] {
  return Array.isArray(value) ? value.map(text).filter(Boolean) : [];
}

function label(value: unknown): string | null {
  const raw = text(value);
  return raw ? raw.replace(/[-_]+/g, " ") : null;
}

/**
 * What the AI app may know about the logged-in job seeker: enough to search
 * and talk to them well. Allow-list only. Never included: phone number, date
 * of birth, gender, pincode, photo, resume files, ids, account internals.
 */
export function presentProfile(row: Row, frontendUrl: string) {
  const fullName = text(row.fullName);
  const education = row.education && typeof row.education === "object" ? (row.education as Row) : null;
  const completion = evaluateJobSeekerProfileCompletion(row as Parameters<typeof evaluateJobSeekerProfileCompletion>[0]);
  return {
    name: fullName.split(/\s+/)[0] || null,
    language: text(row.whatsappLanguage) || null,
    lookingFor: {
      jobRole: text(row.jobRole) || null,
      jobType: label(row.jobType),
      workMode: label(row.workMode),
      preferredLocation: text(row.preferredJobLocation) || null,
      expectedSalary:
        typeof row.expectedSalary === "number" && row.expectedSalary > 0
          ? { amount: row.expectedSalary, per: label(row.expectedSalaryPeriod) ?? "per month" }
          : null,
      availability: label(row.availabilityStatus),
    },
    livesIn: [text(row.city), text(row.state)].filter(Boolean).join(", ") || null,
    skills: words(row.skills).slice(0, 30),
    languagesSpoken: words(row.languages),
    education: education
      ? {
          level: label(education.level),
          course:
            [text(education.degree), text(education.trade), text(education.stream), text(education.branch), text(education.specialization)]
              .filter(Boolean)
              .join(", ") || null,
          passingYear: text(education.passingYear) || null,
        }
      : null,
    experience: {
      type: label(row.experienceType),
      jobs: list(row.experiences)
        .slice(0, 10)
        .map((job) => ({
          role: text(job.jobRole) || null,
          company: text(job.companyName) || null,
          industry: text(job.industry) || null,
          location: text(job.location) || null,
          duration: text(job.duration) || null,
          current: job.currentlyWorking === true,
        })),
    },
    summary: truncateText(text(row.professionalSummary), 600) || null,
    profile: {
      completePercent: completion.percent,
      readyToApply: completion.isComplete,
      missing: completion.sections.filter((section) => !section.completed).map((section) => section.label),
      editUrl: `${frontendUrl.replace(/\/+$/, "")}/job-seeker/profile`,
    },
  };
}

function pageInfo(pagination: Row) {
  return {
    page: Number(pagination.page ?? 1),
    totalPages: Number(pagination.totalPages ?? 1),
    total: Number(pagination.total ?? 0),
  };
}

const JOB_ID = z.string().trim().describe("AsliJobs job ID, e.g. AJ-2026-000123");

/** Who the seeker tools run as: always a logged-in job seeker. */
export type SeekerToolContext = { deps: McpSeekerDeps; frontendUrl: string; jobSeekerId: string };

const parseJobId = (value: string) => publicJobIdParamsSchema.parse({ publicJobId: value }).publicJobId.toUpperCase();

/** Job seeker account tools, shared by the MCP server and the website chatbot. */
export const SEEKER_TOOLS: AsliJobsTool<SeekerToolContext>[] = [
  defineTool({
    name: "my_profile",
    title: "About me",
    description:
      "The logged-in user's AsliJobs profile: first name, language, the job they want (role, type, place, salary), " +
      "where they live, skills, education, work experience and whether the profile is ready to apply. " +
      "Call this first once the account is connected, then use it to pick search filters and to talk to the user by name in their language. " +
      "Do not read the whole profile back to the user unless they ask.",
    inputShape: {},
    annotations: { title: "About me", ...READ_ONLY },
    handler: async (_args, ctx: SeekerToolContext) =>
      presentProfile(await ctx.deps.getProfile(ctx.jobSeekerId), ctx.frontendUrl),
  }),

  defineTool({
    name: "apply_to_job",
    title: "Apply to a job",
    description:
      "Apply to an AsliJobs job for the user, with their AsliJobs profile. Only call after the user clearly says yes " +
      "to this exact job (say the job title and company first). If AsliJobs needs more profile details, tell the user and give the job link.",
    inputShape: {
      jobId: JOB_ID,
      resume: z
        .enum(["generated", "uploaded"])
        .optional()
        .describe("Which resume to send: the AsliJobs profile resume (generated) or the user's uploaded file"),
    },
    annotations: { title: "Apply to job", readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    handler: async (args, ctx: SeekerToolContext) => {
      const publicJobId = parseJobId(args.jobId);
      const result = await ctx.deps.applyToJob(ctx.jobSeekerId, publicJobId, args.resume);
      return {
        applied: true,
        jobId: publicJobId,
        status: STATUS_LABELS[text(result.application.status)] ?? "Applied",
        url: publicJobUrl(ctx.frontendUrl, publicJobId),
        next: "The employer can now see the application. Use my_applications to check its status later.",
      };
    },
  }),

  defineTool({
    name: "my_applications",
    title: "My applications",
    description: "Jobs the user has applied to on AsliJobs, newest first, with status (applied, shortlisted, interview, selected…) and interview date.",
    inputShape: {
      status: z.enum(APPLICATION_STATUSES).optional(),
      page: z.number().int().min(1).max(50).optional(),
      limit: z.number().int().min(1).max(20).optional(),
    },
    annotations: { title: "My applications", ...READ_ONLY },
    handler: async (args, ctx: SeekerToolContext) => {
      const result = await ctx.deps.listApplications(ctx.jobSeekerId, {
        status: args.status,
        page: args.page ?? 1,
        limit: args.limit ?? 10,
      });
      return {
        ...pageInfo(result.pagination),
        applications: result.applications.map((row) => presentApplication(row, ctx.frontendUrl)),
      };
    },
  }),

  defineTool({
    name: "save_job",
    title: "Save a job",
    description: "Save an AsliJobs job to the user's saved list so they can look at it or apply later.",
    inputShape: { jobId: JOB_ID },
    annotations: { title: "Save job", readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    handler: async (args, ctx: SeekerToolContext) => {
      const publicJobId = parseJobId(args.jobId);
      await ctx.deps.saveJob(ctx.jobSeekerId, publicJobId);
      return { saved: true, jobId: publicJobId };
    },
  }),

  defineTool({
    name: "remove_saved_job",
    title: "Remove a saved job",
    description: "Remove a job from the user's saved list on AsliJobs.",
    inputShape: { jobId: JOB_ID },
    annotations: { title: "Remove saved job", readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
    handler: async (args, ctx: SeekerToolContext) => {
      const publicJobId = parseJobId(args.jobId);
      const result = await ctx.deps.removeSavedJob(ctx.jobSeekerId, publicJobId);
      return { removed: result.removed, jobId: publicJobId };
    },
  }),

  defineTool({
    name: "my_saved_jobs",
    title: "My saved jobs",
    description: "Jobs the user has saved on AsliJobs.",
    inputShape: {
      page: z.number().int().min(1).max(50).optional(),
      limit: z.number().int().min(1).max(20).optional(),
    },
    annotations: { title: "My saved jobs", ...READ_ONLY },
    handler: async (args, ctx: SeekerToolContext) => {
      const result = await ctx.deps.listSavedJobs(ctx.jobSeekerId, { page: args.page ?? 1, limit: args.limit ?? 10 });
      return {
        ...pageInfo(result.pagination),
        jobs: result.jobs.map((row) => presentSavedJob(row, ctx.frontendUrl)),
      };
    },
  }),
];

export function registerSeekerTools(server: McpServer, options: SeekerToolsOptions): void {
  const { deps, frontendUrl } = options;

  /** Runs the tool for the logged-in job seeker, or asks the AI app to connect the account. */
  const withAccount = async (tool: AsliJobsTool<SeekerToolContext>, args: Record<string, unknown>): Promise<CallToolResult> => {
    if (!options.jobSeekerId) {
      return {
        content: [
          {
            type: "text" as const,
            text: "The user's AsliJobs account is not connected yet. Ask them to tap Connect to log in to AsliJobs once, then try again.",
          },
        ],
        isError: true,
        _meta: {
          "mcp/www_authenticate": [
            `Bearer resource_metadata="${options.resourceMetadataUrl}", error="insufficient_scope", error_description="Connect your AsliJobs account"`,
          ],
        },
      } satisfies CallToolResult;
    }
    const ctx: SeekerToolContext = { deps, frontendUrl, jobSeekerId: options.jobSeekerId };
    return run(async () => ok(await tool.handler(args, ctx)));
  };

  for (const tool of SEEKER_TOOLS) {
    server.registerTool(
      tool.name,
      {
        title: tool.title,
        description: tool.description,
        inputSchema: tool.inputShape,
        annotations: tool.annotations,
        _meta: ACCOUNT_TOOL_META,
      },
      (args: Record<string, unknown>) => withAccount(tool, args),
    );
  }
}
