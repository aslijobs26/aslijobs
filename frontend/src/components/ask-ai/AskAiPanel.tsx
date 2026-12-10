"use client";

import { useId, useState } from "react";
import { requestProductTour } from "@/components/product-tour/start-product-tour";
import { useTranslate } from "@/i18n/translate";
import { showAppToast } from "@/utils/share-job";
import { env } from "@/constants/env";
import {
  AI_APPS,
  buildAiAppHref,
  buildAskAiPrompt,
  buildMcpConnectorUrl,
  type AiAppId,
  type AskAiPromptTemplates,
} from "@/utils/open-ai-app";

export const ASK_AI_TOUR_ID = "seeker-ask-ai-v2";

type AskAiPanelProps = {
  /** Current search keyword, e.g. "Driver". */
  role: string;
  /** Current location label, e.g. "Pune, Maharashtra". */
  location: string;
};

/**
 * "Ask AI" on job search, kept picture-first for people who read little:
 * tap an app logo → the app opens with the job question already written.
 */
export function AskAiPanel({ role, location }: AskAiPanelProps) {
  const t = useTranslate();
  const panelId = useId();
  const [open, setOpen] = useState(false);

  // Public search page only (no hash, nothing private): the fallback for an AI
  // without the AsliJobs connector. Login never travels in the prompt; the AI
  // app connects the account itself through AsliJobs' OAuth consent page.
  const searchUrl =
    typeof window === "undefined" ? "" : `${window.location.origin}${window.location.pathname}${window.location.search}`;
  const templates: AskAiPromptTemplates = {
    roleAndCity: t("askAi.prompt.roleAndCity"),
    roleOnly: t("askAi.prompt.roleOnly"),
    cityOnly: t("askAi.prompt.cityOnly"),
    generic: t("askAi.prompt.generic"),
    setup: { chatgpt: t("askAi.prompt.setup.chatgpt"), claude: t("askAi.prompt.setup.claude") },
    remember: t("askAi.prompt.remember"),
    fallback: t("askAi.prompt.fallback"),
  };
  const promptFor = (appId: AiAppId) =>
    buildAskAiPrompt(templates, {
      appId,
      role,
      city: location,
      searchUrl,
      connectorUrl: buildMcpConnectorUrl(env.apiUrl, appId),
    });
  const userAgent = typeof navigator === "undefined" ? "" : navigator.userAgent;

  // The link's own href does the navigation (a real tap, so iOS Universal
  // Links and Android intents open the installed app). The question is also
  // copied, because some apps open with an empty message box.
  const handleOpenApp = (prompt: string) => {
    void navigator.clipboard?.writeText(prompt).catch(() => {});
    showAppToast(t("askAi.pasteHint"), "success", 5000);
  };

  return (
    <div className="mt-3">
      <button
        type="button"
        data-tour="ask-ai-button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((value) => !value)}
        className="inline-flex h-12 items-center gap-2 rounded-full bg-primary px-5 text-base font-bold text-white shadow-sm transition-colors hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
      >
        <span className="flex -space-x-2" aria-hidden="true">
          {AI_APPS.map((app) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              key={app.id}
              src={app.logo}
              alt=""
              width={24}
              height={24}
              className="size-6 rounded-full border-2 border-white bg-white object-contain p-0.5"
            />
          ))}
        </span>
        {t("askAi.button")}
      </button>

      {open ? (
        <section
          id={panelId}
          data-tour="ask-ai-panel"
          aria-label={t("askAi.title")}
          className="mt-3 rounded-2xl border border-border-subtle bg-surface p-4 shadow-sm sm:p-5"
        >
          <div className="flex items-center justify-between gap-3">
            <p className="flex items-center gap-2 text-lg font-bold text-foreground">
              <i className="bi bi-hand-index-thumb text-xl text-primary" aria-hidden="true" />
              {t("askAi.tapOne")}
            </p>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label={t("askAi.close")}
              className="inline-flex size-10 shrink-0 items-center justify-center rounded-full text-xl text-muted hover:bg-primary-light focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
            >
              <i className="bi bi-x-lg" aria-hidden="true" />
            </button>
          </div>

          <div data-tour="ask-ai-apps" className="mt-4 grid grid-cols-3 gap-2 sm:gap-3">
            {AI_APPS.map((app) => (
              <a
                key={app.id}
                href={buildAiAppHref(app.id, promptFor(app.id), userAgent)}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => handleOpenApp(promptFor(app.id))}
                aria-label={t("askAi.openIn", { app: app.name })}
                className="flex flex-col items-center gap-2 rounded-2xl border-2 border-border bg-white px-2 py-5 text-center transition-colors hover:border-primary hover:bg-primary-light focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 active:scale-95"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={app.logo} alt="" width={56} height={56} className="size-14 object-contain" />
                <span className="text-base font-bold text-foreground">{app.name}</span>
              </a>
            ))}
          </div>

          <p
            data-tour="ask-ai-send"
            className="mt-4 flex items-center justify-center gap-2 text-base font-semibold text-foreground"
          >
            <span
              aria-hidden="true"
              className="inline-flex size-8 items-center justify-center rounded-full bg-foreground text-white"
            >
              <i className="bi bi-arrow-up text-base" />
            </span>
            {t("askAi.thenSend")}
          </p>

          <div className="mt-3 text-center">
            <button
              type="button"
              data-tour-control="true"
              onClick={() => requestProductTour(ASK_AI_TOUR_ID)}
              className="inline-flex h-10 items-center gap-1 rounded-full px-4 text-sm font-semibold text-primary hover:bg-primary-light"
            >
              <i className="bi bi-play-circle-fill text-base" aria-hidden="true" /> {t("askAi.showMe")}
            </button>
          </div>
        </section>
      ) : null}
    </div>
  );
}
