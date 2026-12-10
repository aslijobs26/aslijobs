"use client";

import asliLogo from "@/assets/AsliLogo.svg";
import Image from "next/image";
import { isAxiosError } from "axios";
import { useEffect, useState } from "react";
import { useTranslate } from "@/i18n/translate";
import {
  approveAiConnectRequest,
  denyAiConnectRequest,
  fetchAiConnectRequest,
  type AiConnectApp,
} from "@/services/ai-connect.service";
import { isJobSeekerAuthActive } from "@/utils/auth-realm";
import { buildJobSeekerLoginHref } from "@/utils/safe-return-url";

type ViewState =
  | { kind: "loading" }
  | { kind: "ready"; app: AiConnectApp }
  | { kind: "working"; app: AiConnectApp; approving: boolean }
  | { kind: "leaving"; app: AiConnectApp; approved: boolean }
  | { kind: "error"; expired: boolean };

const AI_LOGOS: Record<string, string> = {
  chatgpt: "/images/ai/chatgpt.png",
  claude: "/images/ai/claude.png",
};

function readRequestId(): string {
  if (typeof window === "undefined") return "";
  return new URLSearchParams(window.location.search).get("request")?.trim() ?? "";
}

function isExpiredError(error: unknown): boolean {
  return isAxiosError(error) && [404, 409, 410].includes(error.response?.status ?? 0);
}

/**
 * Page an AI app (ChatGPT, Claude) opens to connect the user's AsliJobs
 * account. Logged-out users log in first and come straight back here.
 */
export function AiConnectPageContent() {
  const t = useTranslate();
  const [state, setState] = useState<ViewState>({ kind: "loading" });

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      const requestId = readRequestId();
      if (requestId && !isJobSeekerAuthActive()) {
        window.location.replace(buildJobSeekerLoginHref(`/connect?request=${encodeURIComponent(requestId)}`));
        return;
      }
      try {
        if (!requestId) throw new Error("Missing connect request");
        const app = await fetchAiConnectRequest(requestId);
        if (!cancelled) setState({ kind: "ready", app });
      } catch (error) {
        if (!cancelled) setState({ kind: "error", expired: !requestId || isExpiredError(error) });
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  const decide = async (approve: boolean) => {
    if (state.kind !== "ready") return;
    const { app } = state;
    setState({ kind: "working", app, approving: approve });
    try {
      const requestId = readRequestId();
      const redirectUrl = approve
        ? await approveAiConnectRequest(requestId)
        : await denyAiConnectRequest(requestId);
      setState({ kind: "leaving", app, approved: approve });
      window.location.assign(redirectUrl);
    } catch (error) {
      if (isAxiosError(error) && error.response?.status === 401) {
        window.location.replace(buildJobSeekerLoginHref(`/connect?request=${encodeURIComponent(readRequestId())}`));
        return;
      }
      setState({ kind: "error", expired: isExpiredError(error) });
    }
  };

  const app = "app" in state ? state.app : null;
  const appName = app?.appName ?? t("aiConnect.aiApp");
  const appLogo = app ? AI_LOGOS[app.appId] : undefined;

  return (
    <main className="flex min-h-dvh items-center justify-center bg-surface px-4 py-10">
      <div className="w-full max-w-md rounded-3xl border border-border-subtle bg-white p-6 text-center shadow-sm sm:p-8">
        <div className="flex items-center justify-center gap-4" aria-hidden="true">
          <span className="inline-flex size-20 items-center justify-center rounded-2xl border border-border bg-white p-3">
            {appLogo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={appLogo} alt="" width={56} height={56} className="size-14 object-contain" />
            ) : (
              <i className="bi bi-robot text-4xl text-primary" />
            )}
          </span>
          <i className="bi bi-arrow-left-right text-2xl text-muted" />
          <span className="inline-flex size-20 items-center justify-center rounded-2xl border border-border bg-white p-2">
            <Image src={asliLogo} alt="" width={64} height={21} className="h-auto w-16" />
          </span>
        </div>

        {state.kind === "loading" ? (
          <p className="mt-8 text-lg font-semibold text-foreground" role="status">
            <i className="bi bi-hourglass-split mr-2 text-primary" aria-hidden="true" />
            {t("aiConnect.loading")}
          </p>
        ) : null}

        {state.kind === "error" ? (
          <div className="mt-8" role="alert">
            <i className="bi bi-exclamation-circle text-5xl text-red-500" aria-hidden="true" />
            <p className="mt-3 text-lg font-semibold text-foreground">
              {state.expired ? t("aiConnect.expired") : t("aiConnect.failed")}
            </p>
          </div>
        ) : null}

        {state.kind === "ready" || state.kind === "working" ? (
          <>
            <h1 className="mt-8 text-2xl font-bold text-foreground">{t("aiConnect.title", { app: appName })}</h1>
            <p className="mt-3 text-base text-muted">{t("aiConnect.body", { app: appName })}</p>
            <button
              type="button"
              onClick={() => void decide(true)}
              disabled={state.kind === "working"}
              className="mt-8 inline-flex h-16 w-full items-center justify-center gap-3 rounded-2xl bg-primary text-xl font-bold text-white shadow-sm transition-colors hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/30 disabled:opacity-70"
            >
              <i
                className={`bi ${state.kind === "working" && state.approving ? "bi-hourglass-split" : "bi-check-circle-fill"} text-2xl`}
                aria-hidden="true"
              />
              {state.kind === "working" && state.approving ? t("aiConnect.connecting") : t("aiConnect.yes")}
            </button>
            <button
              type="button"
              onClick={() => void decide(false)}
              disabled={state.kind === "working"}
              className="mt-3 inline-flex h-12 w-full items-center justify-center gap-2 rounded-2xl text-base font-semibold text-muted hover:bg-primary-light disabled:opacity-60"
            >
              <i className="bi bi-x-circle text-lg" aria-hidden="true" />
              {t("aiConnect.no")}
            </button>
          </>
        ) : null}

        {state.kind === "leaving" ? (
          <p className="mt-8 text-lg font-semibold text-foreground" role="status">
            <i
              className={`bi ${state.approved ? "bi-check-circle-fill text-primary" : "bi-arrow-return-left text-muted"} mr-2`}
              aria-hidden="true"
            />
            {state.approved ? t("aiConnect.done", { app: appName }) : t("aiConnect.denied")}
          </p>
        ) : null}
      </div>
    </main>
  );
}
