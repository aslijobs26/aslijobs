import { apiClient } from "@/services/api-client";

type ApiSuccess<T> = { success: true; message?: string; data: T };

export type AiConnectApp = { appId: "chatgpt" | "claude" | "other"; appName: string };

// "/jobseekers/…" makes the API client attach the job seeker login.
const base = (requestId: string) => `/jobseekers/ai-connect/${encodeURIComponent(requestId)}`;

export async function fetchAiConnectRequest(requestId: string): Promise<AiConnectApp> {
  const response = await apiClient.get<ApiSuccess<AiConnectApp>>(base(requestId));
  return response.data.data;
}

export async function approveAiConnectRequest(requestId: string): Promise<string> {
  const response = await apiClient.post<ApiSuccess<{ redirectUrl: string }>>(`${base(requestId)}/approve`, {});
  return response.data.data.redirectUrl;
}

export async function denyAiConnectRequest(requestId: string): Promise<string> {
  const response = await apiClient.post<ApiSuccess<{ redirectUrl: string }>>(`${base(requestId)}/deny`, {});
  return response.data.data.redirectUrl;
}
