import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { AppError } from "../../middleware/error.middleware.js";

export const READ_ONLY = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;

/** ChatGPT reads per-tool auth requirements from `securitySchemes`. */
export const PUBLIC_TOOL_META = { securitySchemes: [{ type: "noauth" }] } as const;
export const ACCOUNT_TOOL_META = { securitySchemes: [{ type: "oauth2", scopes: ["jobs"] }] } as const;

export function ok(data: Record<string, unknown>): CallToolResult {
  return {
    content: [{ type: "text", text: JSON.stringify(data) }],
    structuredContent: data,
  };
}

export function fail(message: string): CallToolResult {
  return { content: [{ type: "text", text: message }], isError: true };
}

/** Known errors become readable tool errors; anything else stays generic. */
export async function run(handler: () => Promise<CallToolResult>): Promise<CallToolResult> {
  try {
    return await handler();
  } catch (error) {
    if (error instanceof AppError && error.statusCode < 500) {
      if (error.statusCode === 404 && /job/i.test(error.message)) {
        return fail("This job was not found or is no longer open.");
      }
      return fail(error.message);
    }
    if (error instanceof z.ZodError) {
      return fail(error.issues.map((issue) => issue.message).join("; "));
    }
    console.error("[mcp] tool failed", error);
    return fail("AsliJobs could not complete this request right now. Please try again shortly.");
  }
}
