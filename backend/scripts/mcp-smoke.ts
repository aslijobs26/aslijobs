/**
 * Checks a running AsliJobs MCP server the way ChatGPT and Claude connect to it.
 * Usage: npm run mcp:smoke -- https://<api-host>/mcp ["driver"]
 */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const url = process.argv[2] ?? "http://localhost:5000/mcp";
const query = process.argv[3] ?? "driver";

const client = new Client({ name: "aslijobs-mcp-smoke", version: "1.0.0" });
await client.connect(new StreamableHTTPClientTransport(new URL(url)));

const info = client.getServerVersion();
console.log(`Connected: ${info?.title ?? info?.name} ${info?.version} (${url})`);

const { tools } = await client.listTools();
console.log(`Tools (${tools.length}): ${tools.map((tool) => tool.name).join(", ")}`);

const search = await client.callTool({ name: "search", arguments: { query } });
const text = (search.content as Array<{ type: string; text?: string }>)[0]?.text ?? "";
const results = (JSON.parse(text || "{}").results ?? []) as Array<{ id: string; title: string; url: string }>;
console.log(`search("${query}") → ${results.length} result(s)`);
for (const row of results.slice(0, 3)) console.log(`  ${row.id}  ${row.title}  ${row.url}`);

if (results[0]) {
  const doc = await client.callTool({ name: "fetch", arguments: { id: results[0].id } });
  console.log(`fetch(${results[0].id}) → ${doc.isError ? "ERROR" : "ok"}`);
}

await client.close();
