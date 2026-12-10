/**
 * Website chat assistant: client-side conversation state. Chats are not saved
 * on the server; they live in this tab's sessionStorage and are cleared when
 * the signed-in account changes (login, logout, switching realm).
 */

export type ChatbotRealm = "employer" | "job-seeker" | "guest";

export type ChatbotJobCard = {
  jobId: string;
  title: string;
  company: string;
  location: string;
  salary: string | null;
  url: string;
};

export type ChatbotPendingAction = {
  type: "apply_to_job";
  jobId: string;
  title: string;
  company: string;
  url: string;
};

export type ChatbotMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  /** Local-only notices (errors, apply results) are not sent back to the AI. */
  local?: boolean;
  jobs?: ChatbotJobCard[];
  links?: { label: string; url: string }[];
  pendingAction?: ChatbotPendingAction | null;
  /** Set once the user tapped Yes/No on a pending action. */
  actionState?: "done" | "cancelled" | "failed";
  degraded?: boolean;
};

export const CHATBOT_STORAGE_KEY = "aslijobs_chatbot_v1";
export const CHATBOT_MAX_SENT_TURNS = 12;
export const CHATBOT_MAX_STORED_MESSAGES = 60;
export const CHATBOT_MAX_INPUT = 1000;

type Stored = { realm: ChatbotRealm; messages: ChatbotMessage[] };

/** The turns sent to the server: real user/assistant turns only, newest last, starting with a user turn. */
export function toApiHistory(messages: ChatbotMessage[]): { role: "user" | "assistant"; content: string }[] {
  const turns = messages
    .filter((message) => !message.local && message.content.trim())
    .map((message) => ({ role: message.role, content: message.content.slice(0, 4000) }))
    .slice(-CHATBOT_MAX_SENT_TURNS);
  while (turns.length && turns[0]!.role !== "user") turns.shift();
  return turns;
}

export function loadChatHistory(storage: Pick<Storage, "getItem"> | null, realm: ChatbotRealm): ChatbotMessage[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(CHATBOT_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as Stored;
    if (parsed.realm !== realm || !Array.isArray(parsed.messages)) return [];
    return parsed.messages.filter((message) => message && (message.role === "user" || message.role === "assistant"));
  } catch {
    return [];
  }
}

export function saveChatHistory(storage: Pick<Storage, "setItem" | "removeItem"> | null, realm: ChatbotRealm, messages: ChatbotMessage[]): void {
  if (!storage) return;
  try {
    if (!messages.length) {
      storage.removeItem(CHATBOT_STORAGE_KEY);
      return;
    }
    const stored: Stored = { realm, messages: messages.slice(-CHATBOT_MAX_STORED_MESSAGES) };
    storage.setItem(CHATBOT_STORAGE_KEY, JSON.stringify(stored));
  } catch {
    // storage full or blocked: the chat still works for this page view
  }
}

let counter = 0;
export function chatMessageId(): string {
  counter += 1;
  return `${Date.now().toString(36)}-${counter}`;
}
