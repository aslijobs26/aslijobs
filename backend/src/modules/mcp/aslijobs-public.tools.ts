import { z } from "zod";
import { JOB_EXPERIENCE_LEVELS, JOB_TYPES, WORK_MODES } from "../../constants/job.constants.js";
import { publicJobIdParamsSchema, publicJobsQuerySchema, similarPublicJobsQuerySchema } from "../jobs/job.validation.js";
import { defineTool, type AsliJobsTool } from "./aslijobs-tool.js";
import type { McpPublicDeps } from "./mcp-public.server.js";
import { presentJobDetail, presentJobSummary } from "./mcp-public.presenter.js";
import { READ_ONLY } from "./mcp.result.js";

export const LANGUAGE_CODES = ["en", "hi", "te", "ta", "kn", "ml"] as const;

/**
 * Public tools: logged-out code path, recruiter contact hidden. Shared by the
 * MCP server and the website chatbot.
 */
export const PUBLIC_TOOLS: AsliJobsTool<McpPublicDeps>[] = [
  defineTool({
    name: "search_jobs",
    title: "Search jobs on AsliJobs",
    description:
      "Search active job listings in India on AsliJobs. Use for any request to find a job. " +
      "Filter by keyword (role or skill), city, state, job type, work mode, experience and minimum monthly salary. " +
      "Returns up to 10 jobs per page, each with a link to open and apply. Use list_job_locations if unsure of a city name.",
    inputShape: {
      query: z.string().trim().max(100).optional().describe("Role, skill or company, e.g. 'driver', 'delivery', 'accountant'"),
      city: z.string().trim().max(120).optional().describe("City name, e.g. 'Pune'. Several cities: comma-separated"),
      state: z.string().trim().max(60).optional().describe("State name, e.g. 'Maharashtra'"),
      jobType: z.array(z.enum(JOB_TYPES)).max(3).optional(),
      workMode: z.array(z.enum(WORK_MODES)).max(4).optional().describe("office, field, both or home (work from home)"),
      experience: z.array(z.enum(JOB_EXPERIENCE_LEVELS)).max(9).optional(),
      minSalary: z.number().int().nonnegative().max(10_000_000).optional().describe("Minimum salary in rupees"),
      sort: z.enum(["relevant", "latest"]).optional(),
      language: z.enum(LANGUAGE_CODES).optional().describe("Language for job titles/descriptions when a translation exists"),
      page: z.number().int().min(1).max(50).optional(),
      limit: z.number().int().min(1).max(10).optional(),
    },
    annotations: { title: "Search jobs", ...READ_ONLY },
    handler: async (args, deps: McpPublicDeps) => {
      const query = publicJobsQuerySchema.parse({
        search: args.query ?? "",
        city: args.city,
        state: args.state,
        jobType: args.jobType?.join(","),
        workMode: args.workMode?.join(","),
        experience: args.experience?.join(","),
        minSalary: args.minSalary,
        sort: args.sort ?? "relevant",
        language: args.language ?? "",
        page: args.page ?? 1,
        limit: args.limit ?? 10,
      });
      const result = await deps.listJobs(query);
      const jobs = result.jobs.map((job) => presentJobSummary(job, deps.frontendUrl));
      return {
        total: result.pagination.total,
        page: result.pagination.page,
        totalPages: result.pagination.totalPages,
        jobs,
        ...(jobs.length === 0 ? { hint: "No matching jobs. Try a nearby city, a broader role, or fewer filters." } : {}),
      };
    },
  }),

  defineTool({
    name: "get_job",
    title: "Get job details",
    description:
      "Full details of one AsliJobs job by its job ID (format AJ-YYYY-NNNNNN, from search_jobs): " +
      "description, salary, location, requirements, walk-in interview details and the link to apply.",
    inputShape: {
      jobId: z.string().trim().describe("Job ID, e.g. AJ-2026-000123"),
      language: z.enum(LANGUAGE_CODES).optional(),
    },
    annotations: { title: "Get job details", ...READ_ONLY },
    handler: async (args, deps: McpPublicDeps) => {
      const { publicJobId } = publicJobIdParamsSchema.parse({ publicJobId: args.jobId });
      const result = await deps.getJob(publicJobId.toUpperCase(), args.language ?? "");
      return { job: presentJobDetail(result.job, deps.frontendUrl) };
    },
  }),

  defineTool({
    name: "similar_jobs",
    title: "Find similar jobs",
    description: "Jobs similar to a given AsliJobs job (same kind of role or place). Useful when a job is not a good fit.",
    inputShape: {
      jobId: z.string().trim().describe("Job ID, e.g. AJ-2026-000123"),
      limit: z.number().int().min(1).max(10).optional(),
      language: z.enum(LANGUAGE_CODES).optional(),
    },
    annotations: { title: "Similar jobs", ...READ_ONLY },
    handler: async (args, deps: McpPublicDeps) => {
      const { publicJobId } = publicJobIdParamsSchema.parse({ publicJobId: args.jobId });
      const query = similarPublicJobsQuerySchema.parse({ limit: args.limit ?? 5, language: args.language ?? "" });
      const result = await deps.similarJobs(publicJobId.toUpperCase(), query);
      return { jobs: result.jobs.map((job) => presentJobSummary(job, deps.frontendUrl)) };
    },
  }),

  defineTool({
    name: "list_job_locations",
    title: "Cities and states with jobs",
    description: "States and cities that currently have open jobs on AsliJobs, with job counts. Use to pick valid city names.",
    inputShape: {
      state: z.string().trim().max(60).optional().describe("Only cities in this state"),
    },
    annotations: { title: "Job locations", ...READ_ONLY },
    handler: async (args, deps: McpPublicDeps) => {
      const counts = await deps.locationCounts();
      const wanted = args.state?.toLowerCase();
      const cities = counts.cities
        .filter((row) => !wanted || [row.state, row.stateName].some((value) => value?.toLowerCase() === wanted))
        .slice(0, 100)
        .map((row) => ({ city: row.cityName || row.city, state: row.stateName ?? row.state ?? "", jobs: row.count }));
      return {
        states: counts.states.map((row) => ({ state: row.stateName || row.state, jobs: row.count })),
        cities,
      };
    },
  }),

  defineTool({
    name: "ask_aslijobs",
    title: "Ask about AsliJobs",
    description:
      "Answers questions about using AsliJobs: how to register, apply or post a job, pricing plans, verification, " +
      "safety and policies. Answers come from AsliJobs' own help pages, with a source link.",
    inputShape: {
      question: z.string().trim().min(2).max(300),
      audience: z.enum(["job_seeker", "employer", "general"]).optional(),
      language: z.enum(LANGUAGE_CODES).optional(),
    },
    annotations: { title: "Ask AsliJobs", ...READ_ONLY },
    handler: async (args, deps: McpPublicDeps) => {
      const persona = args.audience === "job_seeker" ? "seeker" : args.audience === "employer" ? "employer" : "general";
      const answer = await deps.askKnowledge({ query: args.question, language: args.language ?? "en", persona });
      if (answer.confidence === "none" || !answer.text.trim()) {
        return { answer: null, hint: "No answer found in AsliJobs help pages.", helpUrl: `${deps.frontendUrl}/help-center` };
      }
      return {
        answer: answer.text,
        confidence: answer.confidence,
        source: { title: answer.sourceTitle, url: answer.sourceUrl },
      };
    },
  }),
];
