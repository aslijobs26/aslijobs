import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  CHATBOT_MAX_SENT_TURNS,
  CHATBOT_STORAGE_KEY,
  loadChatHistory,
  saveChatHistory,
  toApiHistory,
  type ChatbotMessage,
} from "./chatbot-history";

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
    removeItem: (key: string) => void map.delete(key),
    map,
  };
}

const msg = (id: number, role: "user" | "assistant", content: string, extra: Partial<ChatbotMessage> = {}): ChatbotMessage => ({
  id: String(id),
  role,
  content,
  ...extra,
});

describe("toApiHistory", () => {
  it("drops local notices and starts with a user turn", () => {
    const history = toApiHistory([
      msg(1, "assistant", "Hi! greeting", { local: true }),
      msg(2, "user", "driver jobs"),
      msg(3, "assistant", "Here are jobs"),
      msg(4, "assistant", "Applied!", { local: true }),
      msg(5, "user", "thanks"),
    ]);
    assert.deepEqual(history, [
      { role: "user", content: "driver jobs" },
      { role: "assistant", content: "Here are jobs" },
      { role: "user", content: "thanks" },
    ]);
  });

  it("keeps only the newest turns", () => {
    const many = Array.from({ length: 30 }, (_, index) => msg(index, index % 2 ? "assistant" : "user", `m${index}`));
    const history = toApiHistory(many);
    assert.ok(history.length <= CHATBOT_MAX_SENT_TURNS);
    assert.equal(history[0]!.role, "user");
    assert.equal(history.at(-1)!.content, "m29");
  });
});

describe("chat history storage", () => {
  it("round-trips per realm and forgets chats from another account type", () => {
    const storage = memoryStorage();
    saveChatHistory(storage, "job-seeker", [msg(1, "user", "hello")]);
    assert.equal(loadChatHistory(storage, "job-seeker").length, 1);
    assert.equal(loadChatHistory(storage, "guest").length, 0);
    saveChatHistory(storage, "job-seeker", []);
    assert.equal(storage.map.has(CHATBOT_STORAGE_KEY), false);
  });

  it("survives corrupt storage", () => {
    const storage = memoryStorage();
    storage.setItem(CHATBOT_STORAGE_KEY, "{not json");
    assert.deepEqual(loadChatHistory(storage, "guest"), []);
  });
});
