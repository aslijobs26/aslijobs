import { apiClient } from "@/services/api-client";
import type { ChatbotJobCard, ChatbotPendingAction } from "@/utils/chatbot-history";

type ApiSuccess<T> = { success: true; message?: string; data: T };

export type ChatbotReply = {
  reply: string;
  jobs: ChatbotJobCard[];
  pendingAction: ChatbotPendingAction | null;
  links: { label: string; url: string }[];
  degraded: boolean;
};

export async function fetchChatbotStatus(): Promise<{ enabled: boolean }> {
  const response = await apiClient.get<ApiSuccess<{ enabled: boolean }>>("/chatbot/status");
  return response.data.data;
}

export async function sendChatbotMessage(input: {
  messages: { role: "user" | "assistant"; content: string }[];
  language: string;
}): Promise<ChatbotReply> {
  const response = await apiClient.post<ApiSuccess<ChatbotReply>>("/chatbot/message", input, { timeout: 90_000 });
  return response.data.data;
}
