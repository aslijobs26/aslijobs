import type { ToolAnnotations } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";

/**
 * One AsliJobs tool, independent of the transport. The MCP server registers
 * these for ChatGPT/Claude, and the website chatbot hands the same ones to its
 * LLM, so both always run identical logic and allow-list presenters.
 *
 * `handler` returns plain data; callers turn it into an MCP result or an LLM
 * tool message. Errors are thrown (AppError / ZodError) and mapped by caller.
 */
export type AsliJobsTool<Ctx> = {
  name: string;
  title: string;
  description: string;
  inputShape: z.ZodRawShape;
  annotations: ToolAnnotations;
  handler: (args: Record<string, unknown>, ctx: Ctx) => Promise<Record<string, unknown>>;
};

export function defineTool<Ctx, Shape extends z.ZodRawShape>(tool: {
  name: string;
  title: string;
  description: string;
  inputShape: Shape;
  annotations: ToolAnnotations;
  handler: (args: z.infer<z.ZodObject<Shape>>, ctx: Ctx) => Promise<Record<string, unknown>>;
}): AsliJobsTool<Ctx> {
  return tool as unknown as AsliJobsTool<Ctx>;
}
