import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import express from "express";
import { createAsliJobsMcpServer, type McpPublicDeps } from "./mcp-public.server.js";
import type { McpSeekerDeps } from "./mcp-seeker.tools.js";
import { createMcpRouter } from "./mcp.routes.js";

const RESOURCE_METADATA = "https://api.aslijobs.example/.well-known/oauth-protected-resource";

const publicDeps = {
  frontendUrl: "https://aslijobs.example",
  listJobs: async () => ({ jobs: [], pagination: { page: 1, limit: 10, total: 0, totalPages: 1 } }),
  getJob: async () => ({ job: {} }),
  similarJobs: async () => ({ jobs: [] }),
  locationCounts: async () => ({ states: [], cities: [] }),
  askKnowledge: async () => ({ text: "", sourceUrl: "", sourceTitle: "", confidence: "none" as const }),
} satisfies McpPublicDeps;

const seekerDeps: McpSeekerDeps = {
  applyToJob: async () => ({ application: { status: "submitted" } }),
  listApplications: async () => ({ applications: [], pagination: { page: 1, totalPages: 1, total: 0 } }),
  saveJob: async () => ({}),
  removeSavedJob: async () => ({ removed: true }),
  listSavedJobs: async () => ({ jobs: [], pagination: { page: 1, totalPages: 1, total: 0 } }),
  getProfile: async () => ({
    fullName: "Ramesh Kumar",
    whatsappNumber: "9876543210",
    dateOfBirth: new Date("1995-01-01"),
    gender: "male",
    pincode: "411001",
    city: "Pune",
    state: "Maharashtra",
    jobRole: "Driver",
    whatsappLanguage: "hi",
    skills: ["Driving", "Car"],
    experienceType: "experienced",
    experiences: [{ jobRole: "Driver", companyName: "Ola", duration: "2 years", salary: "18000" }],
    profilePhoto: { url: "https://storage.example/secret.jpg" },
  }),
};

// HTTP-level checks of the /mcp endpoints with stubbed services and login.
describe("/mcp HTTP endpoint", () => {
  let baseUrl = "";
  let close: () => Promise<void> = async () => {};

  before(async () => {
    const app = express();
    app.use(express.json());
    app.use(
      "/mcp",
      createMcpRouter({
        resourceMetadataUrl: RESOURCE_METADATA,
        resolveJobSeeker: async (token) => (token === "good-token" ? "seeker-1" : null),
        createServer: (jobSeekerId) =>
          createAsliJobsMcpServer(publicDeps, {
            deps: seekerDeps,
            frontendUrl: publicDeps.frontendUrl,
            jobSeekerId,
            resourceMetadataUrl: RESOURCE_METADATA,
          }),
      }),
    );
    const server = app.listen(0);
    await new Promise<void>((resolve) => server.once("listening", () => resolve()));
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`;
    close = () => new Promise<void>((resolve) => server.close(() => resolve()));
  });

  after(() => close());

  const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
    fetch(`${baseUrl}${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        "mcp-protocol-version": "2025-06-18",
        ...headers,
      },
      body: JSON.stringify(body),
    });

  const INIT = {
    jsonrpc: "2.0",
    id: 1,
    method: "initialize",
    params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } },
  };

  it("initializes and lists public and account tools without a login", async () => {
    const init = await post("", INIT);
    assert.equal(init.status, 200);
    const initBody = (await init.json()) as {
      result: { serverInfo: { name: string; websiteUrl?: string; icons?: unknown[] }; instructions?: string };
    };
    assert.equal(initBody.result.serverInfo.name, "aslijobs");
    assert.equal(initBody.result.serverInfo.websiteUrl, "https://aslijobs.example");
    assert.equal(initBody.result.serverInfo.icons?.length, 1);
    assert.match(initBody.result.instructions ?? "", /user's language/);
    assert.equal(init.headers.get("mcp-session-id"), null);

    const list = await post("", { jsonrpc: "2.0", id: 2, method: "tools/list", params: {} });
    const listBody = (await list.json()) as { result: { tools: Array<{ name: string; _meta?: Record<string, unknown> }> } };
    const byName = new Map(listBody.result.tools.map((tool) => [tool.name, tool]));
    assert.equal(byName.size, 13);
    assert.deepEqual(byName.get("search_jobs")?._meta?.securitySchemes, [{ type: "noauth" }]);
    assert.deepEqual(byName.get("apply_to_job")?._meta?.securitySchemes, [{ type: "oauth2", scopes: ["jobs"] }]);
  });

  it("asks the AI app to connect when an account tool is called without a login", async () => {
    const res = await post("", {
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: { name: "my_applications", arguments: {} },
    });
    assert.equal(res.status, 200);
    const body = (await res.json()) as { result: { isError?: boolean; _meta?: Record<string, string[]> } };
    assert.equal(body.result.isError, true);
    assert.match(body.result._meta?.["mcp/www_authenticate"]?.[0] ?? "", /resource_metadata="https:\/\/api\.aslijobs\.example/);
  });

  it("runs account tools for a logged-in job seeker", async () => {
    const res = await post(
      "",
      { jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "apply_to_job", arguments: { jobId: "AJ-2026-000123" } } },
      { authorization: "Bearer good-token" },
    );
    const body = (await res.json()) as { result: { isError?: boolean; structuredContent?: Record<string, unknown> } };
    assert.notEqual(body.result.isError, true);
    assert.equal(body.result.structuredContent?.applied, true);
  });

  it("tells the AI about the logged-in user without private details", async () => {
    const res = await post(
      "",
      { jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "my_profile", arguments: {} } },
      { authorization: "Bearer good-token" },
    );
    const body = (await res.json()) as { result: { isError?: boolean; structuredContent?: Record<string, any> } };
    assert.notEqual(body.result.isError, true);
    const profile = body.result.structuredContent ?? {};
    assert.equal(profile.name, "Ramesh");
    assert.equal(profile.language, "hi");
    assert.equal(profile.lookingFor.jobRole, "Driver");
    assert.equal(profile.livesIn, "Pune, Maharashtra");
    assert.deepEqual(profile.skills, ["Driving", "Car"]);
    assert.equal(profile.experience.jobs[0].company, "Ola");
    assert.equal(profile.profile.editUrl, "https://aslijobs.example/job-seeker/profile");
    const raw = JSON.stringify(body);
    for (const secret of ["9876543210", "1995", "411001", "secret.jpg", "Kumar", "18000", "male"]) {
      assert.equal(raw.includes(secret), false, `profile leaked ${secret}`);
    }
  });

  it("returns 401 with a connect challenge for a bad token", async () => {
    const res = await post("", INIT, { authorization: "Bearer expired" });
    assert.equal(res.status, 401);
    assert.match(res.headers.get("www-authenticate") ?? "", /resource_metadata=".+", error="invalid_token"/);
  });

  it("/mcp/account requires a login up front", async () => {
    const anonymous = await post("/account", INIT);
    assert.equal(anonymous.status, 401);
    assert.match(anonymous.headers.get("www-authenticate") ?? "", /^Bearer resource_metadata=/);

    const loggedIn = await post("/account", INIT, { authorization: "Bearer good-token" });
    assert.equal(loggedIn.status, 200);
  });

  it("rejects browser requests from unknown origins", async () => {
    const res = await post("", { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }, { origin: "https://evil.example" });
    assert.equal(res.status, 403);
  });

  it("only accepts POST", async () => {
    const res = await fetch(baseUrl, { method: "GET" });
    assert.equal(res.status, 405);
    assert.equal(res.headers.get("allow"), "POST");
  });
});
