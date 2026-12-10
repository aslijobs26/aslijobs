import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowDown,
  ArrowUp,
  Bot,
  CheckCircle2,
  KeyRound,
  Pencil,
  Plus,
  RotateCcw,
  Route,
  Trash2,
  X,
  Zap,
} from "lucide-react";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { OperationsLayout } from "../components/operations/layout/OperationsLayout";
import { useOperationsPermissions } from "../hooks/use-operations-permissions";
import {
  createChatbotProvider,
  deleteChatbotProvider,
  fetchChatbotOverview,
  fetchChatbotPresets,
  fetchChatbotUsage,
  reorderChatbotProviders,
  resetChatbotProviderHealth,
  testChatbotProvider,
  updateChatbotProvider,
  updateChatbotSettings,
  type ChatbotOverview,
  type ChatbotPreset,
  type ChatbotProvider,
  type ChatbotRoutingDecision,
  type ChatbotRoutingMode,
  type ChatbotSettings,
  type ChatbotSkipReason,
  type ChatbotTestResult,
} from "../services/operations-chatbot.service";
import { getOperationsApiErrorMessage } from "../utils/operations-api-errors";
import { cn } from "../utils/cn";
import { operationsFieldInputClassName } from "../components/ui/OperationsFormField";

const OVERVIEW_KEY = ["operations", "chatbot", "overview"] as const;
const USAGE_KEY = ["operations", "chatbot", "usage"] as const;

const MODE_LABELS: Record<ChatbotRoutingMode, { label: string; help: string }> = {
  auto: { label: "Auto (priority)", help: "Use the highest-priority provider that is available; move down the list when one is busy, out of quota or failing." },
  least_used: { label: "Least used", help: "Spread traffic: pick the provider that has used the smallest share of its free quota today." },
  round_robin: { label: "Round robin", help: "Rotate through available providers on each message." },
  pinned: { label: "Pinned", help: "Always use one chosen provider (optionally fall back to the others when it is unavailable)." },
};

const SKIP_LABELS: Record<ChatbotSkipReason, string> = {
  disabled: "turned off",
  no_api_key: "no API key",
  invalid_key: "key rejected",
  cooldown: "cooling down",
  quota: "near quota",
  personal_data: "not allowed personal data",
};

const inputClass = `${operationsFieldInputClassName} disabled:opacity-60`;
const buttonClass =
  "inline-flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1.5 text-xs font-medium text-foreground hover:bg-primary-soft disabled:opacity-50";
const primaryButtonClass =
  "inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-white hover:bg-primary-hover disabled:opacity-50";

function Section({ title, icon, children, actions }: { title: string; icon: ReactNode; children: ReactNode; actions?: ReactNode }) {
  return (
    <section className="rounded-xl border border-border bg-surface p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-foreground">
          {icon} {title}
        </h2>
        {actions}
      </div>
      {children}
    </section>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className="text-xs font-medium text-foreground">{label}</span>
      {children}
      {hint ? <span className="block text-[11px] text-muted">{hint}</span> : null}
    </label>
  );
}

function Toggle({ checked, onChange, disabled, label }: { checked: boolean; onChange: (next: boolean) => void; disabled?: boolean; label: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors disabled:opacity-50",
        checked ? "bg-emerald-500" : "bg-gray-300",
      )}
    >
      <span className={cn("inline-block h-4 w-4 rounded-full bg-white shadow transition-transform", checked ? "translate-x-4" : "translate-x-0.5")} />
    </button>
  );
}

function formatNumber(value: number): string {
  return value >= 10_000 ? `${Math.round(value / 1000)}k` : value.toLocaleString("en-IN");
}

function UsageBar({ label, used, limit }: { label: string; used: number; limit: number }) {
  const share = limit > 0 ? Math.min(used / limit, 1) : 0;
  return (
    <div className="min-w-[110px]">
      <div className="flex justify-between text-[10px] text-muted">
        <span>{label}</span>
        <span>
          {formatNumber(used)}
          {limit > 0 ? ` / ${formatNumber(limit)}` : ""}
        </span>
      </div>
      {limit > 0 ? (
        <div className="mt-0.5 h-1.5 overflow-hidden rounded-full bg-gray-200">
          <div
            className={cn("h-full rounded-full", share >= 0.9 ? "bg-red-500" : share >= 0.7 ? "bg-amber-500" : "bg-emerald-500")}
            style={{ width: `${Math.max(share * 100, used > 0 ? 3 : 0)}%` }}
          />
        </div>
      ) : null}
    </div>
  );
}

function HealthBadge({ provider }: { provider: ChatbotProvider }) {
  const { health } = provider;
  let tone = "border-emerald-200 bg-emerald-50 text-emerald-800";
  let text = "Healthy";
  if (!provider.enabled) {
    tone = "border-gray-200 bg-gray-50 text-gray-600";
    text = "Off";
  } else if (provider.requiresApiKey && !provider.hasApiKey) {
    tone = "border-amber-200 bg-amber-50 text-amber-800";
    text = "Needs key";
  } else if (health.state === "invalid_key") {
    tone = "border-red-200 bg-red-50 text-red-800";
    text = "Key rejected";
  } else if (health.state === "cooldown") {
    tone = "border-amber-200 bg-amber-50 text-amber-800";
    const seconds = health.until ? Math.max(0, Math.round((health.until - Date.now()) / 1000)) : 0;
    text = `Cooling down ${seconds >= 60 ? `${Math.ceil(seconds / 60)}m` : `${seconds}s`}`;
  }
  return (
    <span title={health.lastError ?? undefined} className={cn("inline-flex rounded-full border px-2 py-0.5 text-[11px] font-medium", tone)}>
      {text}
    </span>
  );
}

function RoutingLine({ title, decision, providers }: { title: string; decision: ChatbotRoutingDecision; providers: ChatbotProvider[] }) {
  const name = (id: string) => providers.find((provider) => provider.id === id)?.label ?? id;
  return (
    <div className="space-y-1">
      <p className="text-xs font-medium text-foreground">{title}</p>
      {decision.order.length ? (
        <p className="text-sm text-foreground">
          {decision.order.map((id, index) => (
            <span key={id}>
              {index > 0 ? <span className="mx-1 text-muted">→</span> : null}
              <span className={index === 0 ? "font-semibold" : ""}>{name(id)}</span>
            </span>
          ))}
        </p>
      ) : (
        <p className="text-sm text-red-700">No provider available: the chat answers from help pages only.</p>
      )}
      {decision.skipped.length ? (
        <p className="text-[11px] text-muted">
          Skipped: {decision.skipped.map((skip) => `${name(skip.id)} (${SKIP_LABELS[skip.reason]})`).join(", ")}
        </p>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ */

type ProviderDraft = {
  presetKey: string;
  label: string;
  baseUrl: string;
  model: string;
  apiKey: string;
  clearApiKey: boolean;
  rpm: string;
  rpd: string;
  tpd: string;
  allowPersonalData: boolean;
  mayTrainOnData: boolean;
  notes: string;
};

function draftFromPreset(preset: ChatbotPreset): ProviderDraft {
  return {
    presetKey: preset.key,
    label: preset.label,
    baseUrl: preset.baseUrl,
    model: preset.model,
    apiKey: "",
    clearApiKey: false,
    rpm: String(preset.limits.rpm),
    rpd: String(preset.limits.rpd),
    tpd: String(preset.limits.tpd),
    allowPersonalData: !preset.mayTrainOnData,
    mayTrainOnData: preset.mayTrainOnData,
    notes: "",
  };
}

function draftFromProvider(provider: ChatbotProvider): ProviderDraft {
  return {
    presetKey: provider.presetKey,
    label: provider.label,
    baseUrl: provider.baseUrl,
    model: provider.model,
    apiKey: "",
    clearApiKey: false,
    rpm: String(provider.limits.rpm),
    rpd: String(provider.limits.rpd),
    tpd: String(provider.limits.tpd),
    allowPersonalData: provider.allowPersonalData,
    mayTrainOnData: provider.mayTrainOnData,
    notes: provider.notes,
  };
}

function ProviderDialog({
  presets,
  editing,
  onClose,
  onSaved,
}: {
  presets: ChatbotPreset[];
  editing: ChatbotProvider | null;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const initialPreset = presets.find((preset) => preset.key === (editing?.presetKey ?? "groq")) ?? presets[0];
  const [draft, setDraft] = useState<ProviderDraft>(() =>
    editing ? draftFromProvider(editing) : initialPreset ? draftFromPreset(initialPreset) : draftFromPreset({
      key: "custom", label: "Custom", baseUrl: "", model: "", suggestedModels: [], authHeader: "bearer",
      limits: { rpm: 0, rpd: 0, tpd: 0 }, mayTrainOnData: true, requiresApiKey: false, signupUrl: "", notes: "",
    }),
  );
  const [error, setError] = useState<string | null>(null);
  const preset = presets.find((item) => item.key === draft.presetKey);
  const set = <K extends keyof ProviderDraft>(key: K, value: ProviderDraft[K]) => setDraft((current) => ({ ...current, [key]: value }));
  const toLimit = (value: string) => Math.max(0, Math.round(Number(value) || 0));

  const save = useMutation({
    mutationFn: async () => {
      const payload = {
        label: draft.label.trim(),
        baseUrl: draft.baseUrl.trim(),
        model: draft.model.trim(),
        limits: { rpm: toLimit(draft.rpm), rpd: toLimit(draft.rpd), tpd: toLimit(draft.tpd) },
        allowPersonalData: draft.allowPersonalData,
        mayTrainOnData: draft.mayTrainOnData,
        notes: draft.notes.trim(),
        ...(draft.apiKey.trim() ? { apiKey: draft.apiKey.trim() } : {}),
      };
      if (editing) {
        await updateChatbotProvider(editing.id, { ...payload, ...(draft.clearApiKey ? { clearApiKey: true } : {}) });
        return "Provider saved.";
      }
      await createChatbotProvider({ presetKey: draft.presetKey, ...payload });
      return "Provider added. Press Test to check it.";
    },
    onSuccess: (message) => onSaved(message),
    onError: (err) => setError(getOperationsApiErrorMessage(err)),
  });

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-[80] flex items-start justify-center overflow-y-auto bg-foreground/25 p-4 sm:items-center" role="dialog" aria-modal="true" aria-label={editing ? "Edit provider" : "Add provider"}>
      <div className="w-full max-w-xl rounded-xl border border-border bg-surface p-5 shadow-xl">
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-base font-semibold text-foreground">{editing ? `Edit ${editing.label}` : "Add a free AI provider"}</h3>
          <button type="button" className="rounded p-1 text-muted hover:text-foreground" onClick={onClose} aria-label="Close">
            <X className="h-4 w-4" />
          </button>
        </div>

        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            setError(null);
            save.mutate();
          }}
        >
          {!editing ? (
            <Field label="Provider">
              <select
                className={inputClass}
                value={draft.presetKey}
                onChange={(event) => {
                  const next = presets.find((item) => item.key === event.target.value);
                  if (next) setDraft(draftFromPreset(next));
                }}
              >
                {presets.map((item) => (
                  <option key={item.key} value={item.key}>
                    {item.label}
                  </option>
                ))}
              </select>
            </Field>
          ) : null}

          {preset?.notes ? (
            <p className="rounded-md bg-primary-soft px-3 py-2 text-xs text-muted">
              {preset.notes}{" "}
              {preset.signupUrl ? (
                <a className="font-medium text-primary underline" href={preset.signupUrl} target="_blank" rel="noreferrer">
                  Get a free key
                </a>
              ) : null}
            </p>
          ) : null}

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Name">
              <input className={inputClass} value={draft.label} onChange={(event) => set("label", event.target.value)} required maxLength={80} />
            </Field>
            <Field label="Model" hint={preset?.suggestedModels.length ? "Pick a suggestion or type any model id" : undefined}>
              <input className={inputClass} list="chatbot-model-suggestions" value={draft.model} onChange={(event) => set("model", event.target.value)} required maxLength={200} />
              <datalist id="chatbot-model-suggestions">
                {preset?.suggestedModels.map((model) => <option key={model} value={model} />)}
              </datalist>
            </Field>
          </div>

          <Field label="Base URL" hint="OpenAI-compatible; the chatbot calls {Base URL}/chat/completions">
            <input className={inputClass} value={draft.baseUrl} onChange={(event) => set("baseUrl", event.target.value)} required maxLength={500} />
          </Field>

          <Field
            label="API key"
            hint={editing?.hasApiKey ? `Saved key: ${editing.apiKeyHint}. Leave blank to keep it.` : "Stored encrypted. It is never shown again."}
          >
            <input
              className={inputClass}
              type="password"
              autoComplete="off"
              value={draft.apiKey}
              onChange={(event) => set("apiKey", event.target.value)}
              placeholder={editing?.hasApiKey ? "••••••••" : preset?.requiresApiKey ? "Paste API key" : "Optional"}
              disabled={draft.clearApiKey}
              maxLength={1000}
            />
          </Field>
          {editing?.hasApiKey ? (
            <label className="flex items-center gap-2 text-xs text-foreground">
              <input type="checkbox" checked={draft.clearApiKey} onChange={(event) => set("clearApiKey", event.target.checked)} />
              Remove the saved key
            </label>
          ) : null}

          <div>
            <p className="mb-1 text-xs font-medium text-foreground">Free-tier limits (0 = no limit)</p>
            <div className="grid grid-cols-3 gap-2">
              <Field label="Requests / minute">
                <input className={inputClass} inputMode="numeric" value={draft.rpm} onChange={(event) => set("rpm", event.target.value)} />
              </Field>
              <Field label="Requests / day">
                <input className={inputClass} inputMode="numeric" value={draft.rpd} onChange={(event) => set("rpd", event.target.value)} />
              </Field>
              <Field label="Tokens / day">
                <input className={inputClass} inputMode="numeric" value={draft.tpd} onChange={(event) => set("tpd", event.target.value)} />
              </Field>
            </div>
            <p className="mt-1 text-[11px] text-muted">The chatbot stops using a provider once it nears any of these, and switches to the next one.</p>
          </div>

          <div className="space-y-2 rounded-md border border-border p-3">
            <label className="flex items-start gap-2 text-xs text-foreground">
              <input type="checkbox" checked={draft.mayTrainOnData} onChange={(event) => set("mayTrainOnData", event.target.checked)} />
              <span>This provider may use free-tier prompts for training</span>
            </label>
            <label className="flex items-start gap-2 text-xs text-foreground">
              <input type="checkbox" checked={draft.allowPersonalData} onChange={(event) => set("allowPersonalData", event.target.checked)} />
              <span>
                Allow logged-in chats (profile, applications, employer stats).
                {draft.mayTrainOnData && draft.allowPersonalData ? (
                  <span className="block text-amber-700">Users' personal data may be used for training by this provider.</span>
                ) : null}
              </span>
            </label>
          </div>

          <Field label="Notes">
            <input className={inputClass} value={draft.notes} onChange={(event) => set("notes", event.target.value)} maxLength={500} />
          </Field>

          {error ? <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">{error}</p> : null}

          <div className="flex justify-end gap-2 pt-1">
            <button type="button" className={buttonClass} onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className={primaryButtonClass} disabled={save.isPending}>
              {save.isPending ? "Saving…" : editing ? "Save" : "Add provider"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */

function SettingsPanel({ overview, canManage, onSaved, onError }: { overview: ChatbotOverview; canManage: boolean; onSaved: (message: string) => void; onError: (message: string) => void }) {
  const [draft, setDraft] = useState<ChatbotSettings>(overview.settings);
  useEffect(() => setDraft(overview.settings), [overview.settings]);
  const dirty = JSON.stringify(draft) !== JSON.stringify(overview.settings);

  const save = useMutation({
    mutationFn: (input: Partial<ChatbotSettings>) => updateChatbotSettings(input),
    onSuccess: () => onSaved("Settings saved."),
    onError: (err) => onError(getOperationsApiErrorMessage(err)),
  });

  const { updatedAt: _ignored, ...payload } = draft;
  const number = (value: string, fallback: number) => (Number.isFinite(Number(value)) && value !== "" ? Number(value) : fallback);

  return (
    <Section
      title="Chatbot settings"
      icon={<Bot className="h-4 w-4" />}
      actions={
        <div className="flex items-center gap-2">
          <span className="text-xs text-muted">{overview.settings.enabled ? "Live on website" : "Hidden on website"}</span>
          <Toggle
            label="Chatbot on website"
            checked={overview.settings.enabled}
            disabled={!canManage || save.isPending}
            onChange={(enabled) => save.mutate({ enabled })}
          />
        </div>
      }
    >
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        <Field label="Provider selection" hint={MODE_LABELS[draft.routingMode].help}>
          <select
            className={inputClass}
            disabled={!canManage}
            value={draft.routingMode}
            onChange={(event) => setDraft({ ...draft, routingMode: event.target.value as ChatbotRoutingMode })}
          >
            {(Object.keys(MODE_LABELS) as ChatbotRoutingMode[]).map((mode) => (
              <option key={mode} value={mode}>
                {MODE_LABELS[mode].label}
              </option>
            ))}
          </select>
        </Field>
        {draft.routingMode === "pinned" ? (
          <Field label="Pinned provider">
            <select
              className={inputClass}
              disabled={!canManage}
              value={draft.pinnedProviderId}
              onChange={(event) => setDraft({ ...draft, pinnedProviderId: event.target.value })}
            >
              <option value="">Choose…</option>
              {overview.providers.map((provider) => (
                <option key={provider.id} value={provider.id}>
                  {provider.label}
                </option>
              ))}
            </select>
            <label className="mt-1 flex items-center gap-2 text-[11px] text-foreground">
              <input
                type="checkbox"
                disabled={!canManage}
                checked={draft.pinnedFallback}
                onChange={(event) => setDraft({ ...draft, pinnedFallback: event.target.checked })}
              />
              Fall back to others when it is unavailable
            </label>
          </Field>
        ) : null}
        <Field label="Switch away at quota used" hint="Stop using a provider at this share of any free-tier limit">
          <select
            className={inputClass}
            disabled={!canManage}
            value={String(draft.quotaThreshold)}
            onChange={(event) => setDraft({ ...draft, quotaThreshold: Number(event.target.value) })}
          >
            {[0.7, 0.8, 0.9, 0.95, 1].map((value) => (
              <option key={value} value={String(value)}>
                {Math.round(value * 100)}%
              </option>
            ))}
          </select>
        </Field>
        <Field label="Max tool steps per message" hint="Searches/lookups the AI may do before answering">
          <input
            className={inputClass}
            disabled={!canManage}
            inputMode="numeric"
            value={draft.maxToolRounds}
            onChange={(event) => setDraft({ ...draft, maxToolRounds: number(event.target.value, draft.maxToolRounds) })}
          />
        </Field>
      </div>

      <div className="mt-3 grid gap-3 sm:grid-cols-3 xl:grid-cols-4">
        {(["anonymous", "seeker", "employer"] as const).map((audience) => (
          <Field
            key={audience}
            label={`Daily messages: ${audience === "anonymous" ? "visitors (per IP)" : audience === "seeker" ? "job seekers" : "employers"}`}
            hint="0 = unlimited"
          >
            <input
              className={inputClass}
              disabled={!canManage}
              inputMode="numeric"
              value={draft.dailyCaps[audience]}
              onChange={(event) =>
                setDraft({ ...draft, dailyCaps: { ...draft.dailyCaps, [audience]: number(event.target.value, draft.dailyCaps[audience]) } })
              }
            />
          </Field>
        ))}
        <Field label="Provider timeout (seconds)">
          <input
            className={inputClass}
            disabled={!canManage}
            inputMode="numeric"
            value={Math.round(draft.requestTimeoutMs / 1000)}
            onChange={(event) => setDraft({ ...draft, requestTimeoutMs: number(event.target.value, draft.requestTimeoutMs / 1000) * 1000 })}
          />
        </Field>
      </div>

      {canManage ? (
        <div className="mt-3 flex justify-end gap-2">
          {dirty ? (
            <button type="button" className={buttonClass} onClick={() => setDraft(overview.settings)}>
              Discard
            </button>
          ) : null}
          <button type="button" className={primaryButtonClass} disabled={!dirty || save.isPending} onClick={() => save.mutate(payload)}>
            {save.isPending ? "Saving…" : "Save settings"}
          </button>
        </div>
      ) : null}
    </Section>
  );
}

function UsageChart() {
  const usage = useQuery({ queryKey: USAGE_KEY, queryFn: () => fetchChatbotUsage(7), refetchInterval: 60_000 });
  const series = usage.data ?? [];
  const palette = ["#2563eb", "#16a34a", "#f59e0b", "#dc2626", "#7c3aed", "#0891b2", "#db2777", "#65a30d", "#ea580c", "#475569"];
  const rows = useMemo(() => {
    const days = series[0]?.days.map((day) => day.day) ?? [];
    return days.map((day, index) => {
      const row: Record<string, string | number> = { day: day.slice(5) };
      for (const item of series) row[item.label] = item.days[index]?.requests ?? 0;
      return row;
    });
  }, [series]);

  return (
    <Section title="Requests per day (last 7 days)" icon={<Zap className="h-4 w-4" />}>
      {series.length === 0 ? (
        <p className="text-sm text-muted">No usage yet.</p>
      ) : (
        <div className="h-64">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={rows}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="day" tick={{ fontSize: 11 }} />
              <YAxis allowDecimals={false} tick={{ fontSize: 11 }} width={40} />
              <Tooltip />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              {series.map((item, index) => (
                <Bar key={item.id} dataKey={item.label} stackId="requests" fill={palette[index % palette.length]} />
              ))}
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </Section>
  );
}

export function OperationsChatbotPage() {
  const queryClient = useQueryClient();
  const { can, canKey } = useOperationsPermissions();
  // Same gate as the API: fine key when granted, else the coarse matrix.
  const canManage = canKey("whatsapp.create") || can("whatsapp", "create");
  const overview = useQuery({ queryKey: OVERVIEW_KEY, queryFn: fetchChatbotOverview, refetchInterval: 15_000 });
  const presets = useQuery({ queryKey: ["operations", "chatbot", "presets"], queryFn: fetchChatbotPresets, staleTime: Infinity });
  const [dialog, setDialog] = useState<{ editing: ChatbotProvider | null } | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tests, setTests] = useState<Record<string, ChatbotTestResult | "running">>({});

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 3500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: OVERVIEW_KEY });
    void queryClient.invalidateQueries({ queryKey: USAGE_KEY });
  };
  const done = (message: string) => {
    setError(null);
    setToast(message);
    refresh();
  };
  const action = useMutation({
    mutationFn: async (run: () => Promise<string>) => run(),
    onSuccess: done,
    onError: (err) => setError(getOperationsApiErrorMessage(err)),
  });

  const providers = overview.data?.providers ?? [];

  const move = (index: number, delta: number) => {
    const ids = providers.map((provider) => provider.id);
    const target = index + delta;
    if (target < 0 || target >= ids.length) return;
    [ids[index], ids[target]] = [ids[target]!, ids[index]!];
    action.mutate(async () => {
      await reorderChatbotProviders(ids);
      return "Order saved.";
    });
  };

  const runTest = async (provider: ChatbotProvider) => {
    setTests((current) => ({ ...current, [provider.id]: "running" }));
    try {
      const result = await testChatbotProvider(provider.id);
      setTests((current) => ({ ...current, [provider.id]: result }));
    } catch (err) {
      setTests((current) => ({
        ...current,
        [provider.id]: { ok: false, latencyMs: null, toolCalling: false, reply: null, error: getOperationsApiErrorMessage(err) },
      }));
    }
    refresh();
  };

  return (
    <OperationsLayout title="AI Chatbot" subtitle="Website chat assistant: free AI providers, automatic switching and usage">
      <div className="space-y-4">
        {toast ? <div className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">{toast}</div> : null}
        {error || overview.error ? (
          <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
            {error ?? getOperationsApiErrorMessage(overview.error, "Failed to load chatbot settings")}
          </div>
        ) : null}

        {overview.isLoading ? <p className="text-sm text-muted">Loading…</p> : null}

        {overview.data ? (
          <>
            <SettingsPanel overview={overview.data} canManage={canManage} onSaved={done} onError={setError} />

            <Section title="Who answers next" icon={<Route className="h-4 w-4" />}>
              <div className="grid gap-3 md:grid-cols-2">
                <RoutingLine title="Visitors" decision={overview.data.routing.visitors} providers={providers} />
                <RoutingLine title="Logged-in users (personal data)" decision={overview.data.routing.loggedIn} providers={providers} />
              </div>
              <p className="mt-2 text-[11px] text-muted">
                If a provider fails, hits a rate limit or nears its quota, the next one answers automatically. If none can, the chat answers from the
                help pages. Updates every 15 seconds.
              </p>
            </Section>

            <Section
              title="Providers"
              icon={<KeyRound className="h-4 w-4" />}
              actions={
                canManage ? (
                  <button type="button" className={primaryButtonClass} disabled={!presets.data} onClick={() => setDialog({ editing: null })}>
                    <Plus className="h-3.5 w-3.5" /> Add provider
                  </button>
                ) : null
              }
            >
              {providers.length === 0 ? (
                <p className="text-sm text-muted">
                  No providers yet. Add a free one (Groq, Cerebras or Gemini take a minute to sign up), paste its key and press Test.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[900px] text-left text-sm">
                    <thead className="text-[11px] uppercase tracking-wide text-muted">
                      <tr className="border-b border-border">
                        <th className="py-2 pr-2">Order</th>
                        <th className="py-2 pr-2">Provider</th>
                        <th className="py-2 pr-2">Status</th>
                        <th className="py-2 pr-2">Usage today</th>
                        <th className="py-2 pr-2">Latency</th>
                        <th className="py-2 pr-2">On</th>
                        <th className="py-2 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {providers.map((provider, index) => {
                        const test = tests[provider.id];
                        return (
                          <tr key={provider.id} className="border-b border-border/60 align-top">
                            <td className="py-2 pr-2">
                              <div className="flex items-center gap-1">
                                <span className="w-4 text-xs text-muted">{index + 1}</span>
                                {canManage ? (
                                  <>
                                    <button type="button" className="rounded p-0.5 text-muted hover:text-foreground disabled:opacity-30" disabled={index === 0 || action.isPending} onClick={() => move(index, -1)} aria-label={`Move ${provider.label} up`}>
                                      <ArrowUp className="h-3.5 w-3.5" />
                                    </button>
                                    <button type="button" className="rounded p-0.5 text-muted hover:text-foreground disabled:opacity-30" disabled={index === providers.length - 1 || action.isPending} onClick={() => move(index, 1)} aria-label={`Move ${provider.label} down`}>
                                      <ArrowDown className="h-3.5 w-3.5" />
                                    </button>
                                  </>
                                ) : null}
                              </div>
                            </td>
                            <td className="py-2 pr-2">
                              <p className="font-medium text-foreground">{provider.label}</p>
                              <p className="text-xs text-muted">{provider.model}</p>
                              <p className="text-[11px] text-muted">
                                {provider.hasApiKey ? `Key ${provider.apiKeyHint}` : provider.requiresApiKey ? "No key" : "No key needed"}
                                {provider.mayTrainOnData ? " · may train on data" : ""}
                                {!provider.allowPersonalData ? " · visitors only" : ""}
                              </p>
                              {test === "running" ? (
                                <p className="mt-1 text-[11px] text-muted">Testing…</p>
                              ) : test ? (
                                <p className={cn("mt-1 text-[11px]", test.ok ? "text-emerald-700" : "text-red-700")}>
                                  {test.ok ? (
                                    <>
                                      <CheckCircle2 className="mr-1 inline h-3 w-3" />
                                      Works in {test.latencyMs} ms · tool calling {test.toolCalling ? "yes" : "no (pick another model)"}
                                    </>
                                  ) : (
                                    `Failed: ${test.error}`
                                  )}
                                </p>
                              ) : null}
                            </td>
                            <td className="py-2 pr-2">
                              <HealthBadge provider={provider} />
                              {provider.health.lastError && provider.health.state !== "healthy" ? (
                                <p className="mt-1 max-w-[220px] truncate text-[11px] text-muted" title={provider.health.lastError}>
                                  {provider.health.lastError}
                                </p>
                              ) : null}
                            </td>
                            <td className="space-y-1 py-2 pr-2">
                              <UsageBar label="Requests" used={provider.usage.requestsToday} limit={provider.limits.rpd} />
                              <UsageBar label="Tokens" used={provider.usage.tokensToday} limit={provider.limits.tpd} />
                              <UsageBar label="This minute" used={provider.usage.requestsThisMinute} limit={provider.limits.rpm} />
                              {provider.usage.errorsToday ? <p className="text-[10px] text-red-700">{provider.usage.errorsToday} errors today</p> : null}
                            </td>
                            <td className="py-2 pr-2 text-xs text-foreground">{provider.usage.avgLatencyMs ? `${provider.usage.avgLatencyMs} ms` : "—"}</td>
                            <td className="py-2 pr-2">
                              <Toggle
                                label={`Use ${provider.label}`}
                                checked={provider.enabled}
                                disabled={!canManage || action.isPending}
                                onChange={(enabled) =>
                                  action.mutate(async () => {
                                    await updateChatbotProvider(provider.id, { enabled });
                                    return enabled ? `${provider.label} turned on.` : `${provider.label} turned off.`;
                                  })
                                }
                              />
                            </td>
                            <td className="py-2">
                              {canManage ? (
                                <div className="flex flex-wrap justify-end gap-1">
                                  <button type="button" className={buttonClass} disabled={test === "running"} onClick={() => void runTest(provider)}>
                                    <Zap className="h-3.5 w-3.5" /> Test
                                  </button>
                                  {provider.health.state !== "healthy" ? (
                                    <button
                                      type="button"
                                      className={buttonClass}
                                      onClick={() =>
                                        action.mutate(async () => {
                                          await resetChatbotProviderHealth(provider.id);
                                          return `${provider.label} status reset.`;
                                        })
                                      }
                                    >
                                      <RotateCcw className="h-3.5 w-3.5" /> Reset
                                    </button>
                                  ) : null}
                                  <button type="button" className={buttonClass} onClick={() => setDialog({ editing: provider })} disabled={!presets.data}>
                                    <Pencil className="h-3.5 w-3.5" /> Edit
                                  </button>
                                  <button
                                    type="button"
                                    className={cn(buttonClass, "text-red-700")}
                                    onClick={() => {
                                      if (!window.confirm(`Remove ${provider.label}? Its saved key is deleted.`)) return;
                                      action.mutate(async () => {
                                        await deleteChatbotProvider(provider.id);
                                        return `${provider.label} removed.`;
                                      });
                                    }}
                                    aria-label={`Remove ${provider.label}`}
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              ) : null}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </Section>

            <UsageChart />
          </>
        ) : null}
      </div>

      {dialog && presets.data ? (
        <ProviderDialog
          presets={presets.data}
          editing={dialog.editing}
          onClose={() => setDialog(null)}
          onSaved={(message) => {
            setDialog(null);
            done(message);
          }}
        />
      ) : null}
    </OperationsLayout>
  );
}
