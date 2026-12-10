import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { AppError } from "../../middleware/error.middleware.js";
import { createPublicMcpServer, type McpPublicDeps } from "./mcp-public.server.js";
import { formatSalary, htmlToPlainText, presentJobDetail } from "./mcp-public.presenter.js";

const JOB = {
  id: "665f00000000000000000001",
  jobId: "AJ-2026-000123",
  jobTitle: "Driver",
  companyName: "Sharma Logistics",
  employerId: "665f0000000000000000abcd",
  jobType: "full-time",
  workMode: "field",
  vacancies: 3,
  description: "<p>Drive a <b>delivery van</b>.</p><ul><li>Licence needed</li></ul><script>alert(1)</script>",
  city: "pune",
  cityName: "Pune",
  state: "maharashtra",
  stateName: "Maharashtra",
  locations: [{ city: "pune", cityName: "Pune", state: "maharashtra", stateName: "Maharashtra" }],
  salaryPeriod: "per-month",
  fixedSalary: null,
  minimumSalary: 18000,
  maximumSalary: 22000,
  experience: "1_year",
  publishedAt: "2026-12-01T10:00:00.000Z",
  applyWhatsAppNumber: "919999999999",
  contactMobile: "919999999999",
  contactEmail: "hr@example.com",
  contactPersonName: "Ravi",
  listingPaymentStatus: "paid",
  isApplied: false,
};

function makeDeps(overrides: Partial<McpPublicDeps> = {}) {
  const calls: Record<string, unknown[]> = {};
  const record = (name: string, value: unknown) => {
    (calls[name] ??= []).push(value);
  };
  const deps: McpPublicDeps = {
    frontendUrl: "https://aslijobs.example",
    listJobs: async (query) => {
      record("listJobs", query);
      return { jobs: [JOB], pagination: { page: query.page, limit: query.limit, total: 1, totalPages: 1 } };
    },
    getJob: async (publicJobId, language) => {
      record("getJob", { publicJobId, language });
      return { job: JOB };
    },
    similarJobs: async (publicJobId, query) => {
      record("similarJobs", { publicJobId, query });
      return { jobs: [JOB] };
    },
    locationCounts: async () => ({
      states: [{ state: "maharashtra", stateName: "Maharashtra", count: 4 }],
      cities: [
        { city: "pune", cityName: "Pune", state: "maharashtra", stateName: "Maharashtra", count: 3 },
        { city: "hyderabad", cityName: "Hyderabad", state: "telangana", stateName: "Telangana", count: 1 },
      ],
    }),
    askKnowledge: async (input) => {
      record("askKnowledge", input);
      return { text: "Open the job and tap Apply.", sourceUrl: "https://aslijobs.example/faqs", sourceTitle: "FAQs", confidence: "high" };
    },
    ...overrides,
  };
  return { deps, calls };
}

async function connect(deps: McpPublicDeps) {
  const server = createPublicMcpServer(deps);
  const client = new Client({ name: "test", version: "1.0.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  return client;
}

function payload(result: Awaited<ReturnType<Client["callTool"]>>): Record<string, unknown> {
  const content = result.content as Array<{ type: string; text: string }>;
  return JSON.parse(content[0]!.text) as Record<string, unknown>;
}

const FORBIDDEN_KEYS = [
  "applyWhatsAppNumber",
  "contactMobile",
  "contactEmail",
  "contactPersonName",
  "employerId",
  "listingPaymentStatus",
  "isApplied",
];

function assertNoPrivateFields(value: unknown): void {
  const json = JSON.stringify(value);
  for (const key of FORBIDDEN_KEYS) {
    assert.ok(!json.includes(`"${key}"`), `response must not contain ${key}`);
  }
  assert.ok(!json.includes("919999999999"), "response must not contain recruiter phone");
  assert.ok(!json.includes("hr@example.com"), "response must not contain recruiter email");
  assert.ok(!json.includes("665f0000"), "response must not contain internal ids");
}

describe("public MCP server", () => {
  it("lists exactly the public read-only tools", async () => {
    const client = await connect(makeDeps().deps);
    const { tools } = await client.listTools();
    assert.deepEqual(
      tools.map((tool) => tool.name).sort(),
      ["ask_aslijobs", "fetch", "get_job", "list_job_locations", "search", "search_jobs", "similar_jobs"],
    );
    for (const tool of tools) {
      assert.equal(tool.annotations?.readOnlyHint, true, `${tool.name} must be read-only`);
      assert.equal(tool.annotations?.destructiveHint, false);
    }
  });

  it("search_jobs maps filters to the public query and hides private fields", async () => {
    const { deps, calls } = makeDeps();
    const client = await connect(deps);
    const result = await client.callTool({
      name: "search_jobs",
      arguments: { query: "driver", city: "Pune", workMode: ["field", "home"], minSalary: 15000, limit: 5 },
    });
    assert.notEqual(result.isError, true);
    const query = calls.listJobs![0] as Record<string, unknown>;
    assert.equal(query.search, "driver");
    assert.deepEqual(query.workMode, ["field", "home"]);
    assert.equal(query.minSalary, 15000);
    assert.equal(query.limit, 5);

    const data = payload(result);
    assertNoPrivateFields(data);
    const job = (data.jobs as Array<Record<string, unknown>>)[0]!;
    assert.equal(job.url, "https://aslijobs.example/jobs/AJ-2026-000123");
    assert.equal(job.salary, "₹18,000 – ₹22,000 per month");
    assert.deepEqual(job.locations, ["Pune, Maharashtra"]);
    assert.ok(!String(job.summary).includes("<"));
    assert.ok(!String(job.summary).includes("alert"));
  });

  it("search_jobs rejects limits above 10", async () => {
    const client = await connect(makeDeps().deps);
    const result = await client.callTool({ name: "search_jobs", arguments: { limit: 50 } });
    assert.equal(result.isError, true);
  });

  it("get_job validates the id, normalises case and hides contact details", async () => {
    const { deps, calls } = makeDeps();
    const client = await connect(deps);
    const bad = await client.callTool({ name: "get_job", arguments: { jobId: "123; drop" } });
    assert.equal(bad.isError, true);
    assert.equal(calls.getJob, undefined);

    const result = await client.callTool({ name: "get_job", arguments: { jobId: "aj-2026-000123", language: "hi" } });
    assert.deepEqual(calls.getJob![0], { publicJobId: "AJ-2026-000123", language: "hi" });
    const data = payload(result);
    assertNoPrivateFields(data);
    const job = data.job as Record<string, unknown>;
    assert.match(String(job.description), /Drive a delivery van/);
    assert.match(String(job.howToApply), /AJ-2026-000123/);
  });

  it("turns a missing job into a readable tool error", async () => {
    const client = await connect(
      makeDeps({ getJob: async () => { throw new AppError("Job not found", 404); } }).deps,
    );
    const result = await client.callTool({ name: "get_job", arguments: { jobId: "AJ-2026-000999" } });
    assert.equal(result.isError, true);
    assert.match(JSON.stringify(result.content), /no longer open/);
  });

  it("hides unexpected internal errors", async () => {
    const client = await connect(
      makeDeps({ listJobs: async () => { throw new Error("mongo connection string leaked"); } }).deps,
    );
    const original = console.error;
    console.error = () => {};
    try {
      const result = await client.callTool({ name: "search_jobs", arguments: {} });
      assert.equal(result.isError, true);
      assert.ok(!JSON.stringify(result.content).includes("mongo"));
    } finally {
      console.error = original;
    }
  });

  it("search/fetch follow the ChatGPT connector shape", async () => {
    const { deps, calls } = makeDeps();
    const client = await connect(deps);
    const found = payload(await client.callTool({ name: "search", arguments: { query: "driver" } }));
    assert.equal((calls.listJobs![0] as Record<string, unknown>).search, "driver");
    assert.deepEqual(found.results, [
      { id: "AJ-2026-000123", title: "Driver — Sharma Logistics, Pune, Maharashtra", url: "https://aslijobs.example/jobs/AJ-2026-000123" },
    ]);
    assertNoPrivateFields(found);

    const doc = payload(await client.callTool({ name: "fetch", arguments: { id: "AJ-2026-000123" } }));
    assert.equal(doc.id, "AJ-2026-000123");
    assert.equal(doc.url, "https://aslijobs.example/jobs/AJ-2026-000123");
    assert.match(String(doc.text), /Salary: ₹18,000 – ₹22,000 per month/);
    assert.match(String(doc.text), /Drive a delivery van/);
    assertNoPrivateFields(doc);
  });

  it("list_job_locations filters cities by state", async () => {
    const client = await connect(makeDeps().deps);
    const data = payload(await client.callTool({ name: "list_job_locations", arguments: { state: "Maharashtra" } }));
    assert.deepEqual(data.cities, [{ city: "Pune", state: "Maharashtra", jobs: 3 }]);
  });

  it("ask_aslijobs maps audience to persona and returns the source", async () => {
    const { deps, calls } = makeDeps();
    const client = await connect(deps);
    const data = payload(
      await client.callTool({ name: "ask_aslijobs", arguments: { question: "How do I apply?", audience: "job_seeker" } }),
    );
    assert.deepEqual(calls.askKnowledge![0], { query: "How do I apply?", language: "en", persona: "seeker" });
    assert.equal(data.answer, "Open the job and tap Apply.");
    assert.deepEqual(data.source, { title: "FAQs", url: "https://aslijobs.example/faqs" });
  });
});

describe("MCP presenters", () => {
  it("converts HTML to plain text without scripts", () => {
    assert.equal(
      htmlToPlainText("<p>Hello&nbsp;<b>world</b></p><ul><li>One</li><li>Two</li></ul><style>x{}</style>"),
      "Hello world\n- One\n- Two",
    );
  });

  it("formats salaries", () => {
    assert.equal(formatSalary({ fixedSalary: 15000, salaryPeriod: "per-month" }), "₹15,000 per month");
    assert.equal(formatSalary({ minimumSalary: 300000, salaryPeriod: "per-year" }), "From ₹3,00,000 per year");
    assert.equal(formatSalary({}), null);
  });

  it("presents walk-in details only when enabled", () => {
    const detail = presentJobDetail(
      { ...JOB, walkInEnabled: true, interviewAddress: "Shivaji Nagar", walkInStartDate: "2026-12-10", walkInStartTime: "10:00" },
      "https://aslijobs.example",
    );
    assert.deepEqual(detail.walkIn, { address: "Shivaji Nagar", from: "2026-12-10", to: null, time: "10:00" });
    assert.equal(presentJobDetail(JOB, "https://aslijobs.example").walkIn, null);
  });
});
