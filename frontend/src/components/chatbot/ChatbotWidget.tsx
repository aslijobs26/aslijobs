"use client";

import { useSiteLanguage } from "@/i18n/site-language";
import { useTranslate, type MessageKey } from "@/i18n/translate";
import { fetchChatbotStatus, sendChatbotMessage } from "@/services/chatbot.service";
import { applyToJob } from "@/services/job-seeker-apply.service";
import { getActiveAuthRealm } from "@/utils/auth-realm";
import {
  CHATBOT_MAX_INPUT,
  chatMessageId,
  loadChatHistory,
  saveChatHistory,
  toApiHistory,
  type ChatbotMessage,
  type ChatbotRealm,
} from "@/utils/chatbot-history";
import { cn } from "@/utils/cn";
import { EMPLOYER_ACCESS_TOKEN_STORAGE_KEY, EMPLOYER_AUTH_CHANGE_EVENT } from "@/utils/employer-auth-storage";
import { JOB_SEEKER_ACCESS_TOKEN_STORAGE_KEY, JOB_SEEKER_AUTH_CHANGE_EVENT } from "@/utils/job-seeker-auth-storage";
import { getApiErrorMessage } from "@/utils/normalize-api-error";
import { useQuery } from "@tanstack/react-query";
import { Bot, BriefcaseBusiness, LoaderCircle, MapPin, RotateCcw, SendHorizontal, X } from "lucide-react";
import { Fragment, useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";

function readRealm(): ChatbotRealm {
  if (typeof window === "undefined") return "guest";
  return getActiveAuthRealm() ?? "guest";
}

function sessionStore(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

/** Server links are absolute FRONTEND_URL links; keep navigation inside this site. */
function sitePath(url: string): string {
  try {
    const parsed = new URL(url, window.location.origin);
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return "/";
  }
}

const URL_PATTERN = /(https?:\/\/[^\s)]+)/g;

/** Plain text with clickable links; light markdown (bold markers) is stripped. */
function RichText({ text }: { text: string }) {
  const cleaned = text.replace(/\*\*(.+?)\*\*/g, "$1").replace(/^#{1,6}\s+/gm, "");
  const parts = cleaned.split(URL_PATTERN);
  return (
    <>
      {parts.map((part, index) =>
        index % 2 === 1 ? (
          <a key={index} href={sitePath(part.replace(/[.,]+$/, ""))} className="break-all font-medium text-primary underline">
            {part.replace(/[.,]+$/, "")}
          </a>
        ) : (
          <Fragment key={index}>{part}</Fragment>
        ),
      )}
    </>
  );
}

function useChatRealm(): ChatbotRealm {
  const [realm, setRealm] = useState<ChatbotRealm>("guest");
  useEffect(() => {
    const sync = () => setRealm(readRealm());
    sync();
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === EMPLOYER_ACCESS_TOKEN_STORAGE_KEY || event.key === JOB_SEEKER_ACCESS_TOKEN_STORAGE_KEY) sync();
    };
    window.addEventListener(EMPLOYER_AUTH_CHANGE_EVENT, sync);
    window.addEventListener(JOB_SEEKER_AUTH_CHANGE_EVENT, sync);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(EMPLOYER_AUTH_CHANGE_EVENT, sync);
      window.removeEventListener(JOB_SEEKER_AUTH_CHANGE_EVENT, sync);
      window.removeEventListener("storage", onStorage);
    };
  }, []);
  return realm;
}

const STARTERS: Record<ChatbotRealm, MessageKey[]> = {
  guest: ["chatbot.starters.visitor1", "chatbot.starters.visitor2", "chatbot.starters.visitor3", "chatbot.starters.visitor4"],
  "job-seeker": ["chatbot.starters.seeker1", "chatbot.starters.seeker2", "chatbot.starters.seeker3"],
  employer: ["chatbot.starters.employer1", "chatbot.starters.employer2", "chatbot.starters.employer3"],
};

const GREETING: Record<ChatbotRealm, MessageKey> = {
  guest: "chatbot.greeting.visitor",
  "job-seeker": "chatbot.greeting.seeker",
  employer: "chatbot.greeting.employer",
};

function Bubble({ role, children }: { role: "user" | "assistant"; children: ReactNode }) {
  return (
    <div className={cn("flex", role === "user" ? "justify-end" : "justify-start")}>
      <div
        className={cn(
          "max-w-[88%] whitespace-pre-wrap break-words rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed",
          role === "user"
            ? "rounded-br-md bg-primary text-white"
            : "rounded-bl-md bg-hero-bg text-foreground",
        )}
      >
        {children}
      </div>
    </div>
  );
}

export function ChatbotWidget() {
  const t = useTranslate();
  const language = useSiteLanguage();
  const realm = useChatRealm();
  const status = useQuery({ queryKey: ["chatbot", "status"], queryFn: fetchChatbotStatus, staleTime: 5 * 60_000, retry: false });
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<ChatbotMessage[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [applyingId, setApplyingId] = useState<string | null>(null);
  const loadedRealm = useRef<ChatbotRealm | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const launcherRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();

  // Load this tab's chat for the current account; a different account starts fresh.
  useEffect(() => {
    if (loadedRealm.current === realm) return;
    if (loadedRealm.current !== null) saveChatHistory(sessionStore(), loadedRealm.current, []);
    loadedRealm.current = realm;
    setMessages(loadChatHistory(sessionStore(), realm));
  }, [realm]);

  useEffect(() => {
    if (loadedRealm.current === realm) saveChatHistory(sessionStore(), realm, messages);
  }, [messages, realm]);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, sending, open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    const timer = window.setTimeout(() => inputRef.current?.focus({ preventScroll: true }), 50);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.clearTimeout(timer);
    };
  }, [open]);

  const close = () => {
    setOpen(false);
    window.setTimeout(() => launcherRef.current?.focus({ preventScroll: true }), 0);
  };

  const send = useCallback(
    async (text: string) => {
      const content = text.trim().slice(0, CHATBOT_MAX_INPUT);
      if (!content || sending) return;
      const userMessage: ChatbotMessage = { id: chatMessageId(), role: "user", content };
      const next = [...messages, userMessage];
      setMessages(next);
      setInput("");
      setSending(true);
      try {
        const reply = await sendChatbotMessage({ messages: toApiHistory(next), language: language.code });
        setMessages((current) => [
          ...current,
          {
            id: chatMessageId(),
            role: "assistant",
            content: reply.reply,
            jobs: reply.jobs,
            links: reply.links,
            pendingAction: reply.pendingAction,
            degraded: reply.degraded,
          },
        ]);
      } catch (error) {
        setMessages((current) => [
          ...current,
          { id: chatMessageId(), role: "assistant", content: getApiErrorMessage(error, t("chatbot.errors.generic")), local: true },
        ]);
      } finally {
        setSending(false);
      }
    },
    [language.code, messages, sending, t],
  );

  const settleAction = async (message: ChatbotMessage, accept: boolean) => {
    const action = message.pendingAction;
    if (!action) return;
    const mark = (actionState: ChatbotMessage["actionState"], notice: string) =>
      setMessages((current) => [
        ...current.map((item) => (item.id === message.id ? { ...item, actionState } : item)),
        { id: chatMessageId(), role: "assistant" as const, content: notice, local: true },
      ]);
    if (!accept) {
      mark("cancelled", t("chatbot.confirm.cancelled"));
      return;
    }
    setApplyingId(message.id);
    try {
      await applyToJob(action.jobId);
      mark("done", t("chatbot.confirm.done", { title: action.title }));
    } catch (error) {
      mark("failed", t("chatbot.confirm.failed", { error: getApiErrorMessage(error, t("chatbot.errors.generic")) }));
    } finally {
      setApplyingId(null);
    }
  };

  if (!status.data?.enabled) return null;

  return (
    <>
      {!open ? (
        <button
          ref={launcherRef}
          type="button"
          onClick={() => setOpen(true)}
          aria-label={t("chatbot.open")}
          title={t("chatbot.open")}
          className="fixed z-50 inline-flex size-12 items-center justify-center rounded-full bg-primary text-white shadow-lg transition-transform duration-200 ease-out hover:scale-105 hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 focus-visible:ring-offset-2 active:scale-95 right-5 bottom-[calc(5.875rem+env(safe-area-inset-bottom)+0.75rem+4.25rem)] md:right-7 md:bottom-[6.25rem] md:size-14"
        >
          <Bot className="size-6 md:size-7" strokeWidth={2} aria-hidden="true" />
        </button>
      ) : null}

      {open ? (
        <div
          role="dialog"
          aria-modal="false"
          aria-labelledby={titleId}
          className="fixed inset-0 z-[70] flex flex-col bg-surface md:inset-auto md:right-6 md:bottom-6 md:h-[min(640px,calc(100dvh-3rem))] md:w-[400px] md:overflow-hidden md:rounded-2xl md:border md:border-border-subtle md:shadow-2xl"
        >
          <header className="flex items-center gap-3 border-b border-border-subtle bg-primary px-4 py-3 text-white pt-[calc(0.75rem+env(safe-area-inset-top))] md:pt-3">
            <span className="inline-flex size-9 items-center justify-center rounded-full bg-white/15">
              <Bot className="size-5" aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1">
              <h2 id={titleId} className="truncate text-sm font-semibold">
                {t("chatbot.title")}
              </h2>
              <p className="truncate text-xs text-white/80">{t("chatbot.subtitle")}</p>
            </div>
            {messages.length ? (
              <button
                type="button"
                onClick={() => setMessages([])}
                className="inline-flex size-8 items-center justify-center rounded-lg hover:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
                aria-label={t("chatbot.newChat")}
                title={t("chatbot.newChat")}
              >
                <RotateCcw className="size-4" aria-hidden="true" />
              </button>
            ) : null}
            <button
              type="button"
              onClick={close}
              className="inline-flex size-8 items-center justify-center rounded-lg hover:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
              aria-label={t("chatbot.close")}
            >
              <X className="size-5" aria-hidden="true" />
            </button>
          </header>

          <div ref={listRef} className="flex-1 space-y-3 overflow-y-auto px-3 py-4" aria-live="polite">
            <Bubble role="assistant">{t(GREETING[realm])}</Bubble>

            {messages.length === 0 ? (
              <div className="flex flex-wrap gap-2 pl-1">
                {STARTERS[realm].map((key) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => void send(t(key))}
                    className="rounded-full border border-primary/30 bg-surface px-3 py-1.5 text-xs font-medium text-primary hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
                  >
                    {t(key)}
                  </button>
                ))}
              </div>
            ) : null}

            {messages.map((message) => (
              <div key={message.id} className="space-y-2">
                <Bubble role={message.role}>
                  <RichText text={message.content} />
                </Bubble>

                {message.degraded ? <p className="pl-1 text-[11px] text-muted">{t("chatbot.degraded")}</p> : null}

                {message.jobs?.length ? (
                  <div className="space-y-2 pl-1">
                    {message.jobs.map((job) => (
                      <a
                        key={job.jobId}
                        href={sitePath(job.url)}
                        className="block rounded-xl border border-border-subtle bg-surface px-3 py-2.5 transition-colors hover:border-primary/40 hover:bg-primary/5"
                      >
                        <p className="text-sm font-semibold text-foreground">{job.title}</p>
                        <p className="mt-0.5 flex items-center gap-1 text-xs text-muted">
                          <BriefcaseBusiness className="size-3.5 shrink-0" aria-hidden="true" />
                          <span className="truncate">{job.company}</span>
                        </p>
                        {job.location ? (
                          <p className="mt-0.5 flex items-center gap-1 text-xs text-muted">
                            <MapPin className="size-3.5 shrink-0" aria-hidden="true" />
                            <span className="truncate">{job.location}</span>
                          </p>
                        ) : null}
                        <div className="mt-1 flex items-center justify-between gap-2">
                          <span className="text-xs font-medium text-foreground">{job.salary ?? ""}</span>
                          <span className="text-xs font-semibold text-primary">{t("chatbot.viewJob")} →</span>
                        </div>
                      </a>
                    ))}
                  </div>
                ) : null}

                {message.links?.length ? (
                  <div className="flex flex-wrap gap-2 pl-1">
                    {message.links.map((link) => (
                      <a key={link.url} href={sitePath(link.url)} className="rounded-full border border-border-subtle px-3 py-1 text-xs font-medium text-primary hover:bg-primary/5">
                        {link.label}
                      </a>
                    ))}
                  </div>
                ) : null}

                {message.pendingAction && !message.actionState ? (
                  <div className="ml-1 rounded-xl border border-primary/30 bg-primary/5 p-3">
                    <p className="text-xs font-medium text-muted">{t("chatbot.confirm.title")}</p>
                    <p className="mt-1 text-sm font-semibold text-foreground">{message.pendingAction.title}</p>
                    {message.pendingAction.company ? <p className="text-xs text-muted">{message.pendingAction.company}</p> : null}
                    <div className="mt-2.5 flex gap-2">
                      <button
                        type="button"
                        disabled={applyingId !== null || realm !== "job-seeker"}
                        onClick={() => void settleAction(message, true)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-white hover:bg-primary-hover disabled:opacity-50"
                      >
                        {applyingId === message.id ? <LoaderCircle className="size-3.5 animate-spin" aria-hidden="true" /> : null}
                        {applyingId === message.id ? t("chatbot.confirm.applying") : t("chatbot.confirm.yes")}
                      </button>
                      <button
                        type="button"
                        disabled={applyingId !== null}
                        onClick={() => void settleAction(message, false)}
                        className="rounded-lg border border-border-subtle px-3 py-1.5 text-xs font-medium text-foreground hover:bg-hero-bg disabled:opacity-50"
                      >
                        {t("chatbot.confirm.no")}
                      </button>
                    </div>
                  </div>
                ) : null}
              </div>
            ))}

            {sending ? (
              <div className="flex items-center gap-2 pl-1 text-xs text-muted">
                <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
                {t("chatbot.thinking")}
              </div>
            ) : null}
          </div>

          <form
            className="border-t border-border-subtle bg-surface px-3 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] md:pb-2"
            onSubmit={(event) => {
              event.preventDefault();
              void send(input);
            }}
          >
            <div className="flex items-end gap-2">
              <textarea
                ref={inputRef}
                value={input}
                onChange={(event) => setInput(event.target.value.slice(0, CHATBOT_MAX_INPUT))}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                    event.preventDefault();
                    void send(input);
                  }
                }}
                rows={1}
                placeholder={t("chatbot.placeholder")}
                aria-label={t("chatbot.placeholder")}
                className="max-h-28 min-h-10 flex-1 resize-none rounded-xl border border-border-subtle bg-hero-bg/60 px-3 py-2.5 text-sm text-foreground outline-none placeholder:text-muted focus-visible:border-primary focus-visible:bg-surface"
              />
              <button
                type="submit"
                disabled={!input.trim() || sending}
                aria-label={t("chatbot.send")}
                className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary text-white hover:bg-primary-hover disabled:opacity-40"
              >
                <SendHorizontal className="size-4" aria-hidden="true" />
              </button>
            </div>
            <p className="mt-1.5 text-center text-[10px] text-muted">{t("chatbot.disclaimer")}</p>
          </form>
        </div>
      ) : null}
    </>
  );
}
