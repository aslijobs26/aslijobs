import type { ChatbotRoutingMode } from "./chatbot.models.js";
import type { ChatbotProviderLimits } from "./chatbot-provider-presets.js";
import type { ProviderHealth, ProviderUsage } from "./chatbot-usage.js";

export type RoutableProvider = {
  id: string;
  label: string;
  enabled: boolean;
  hasApiKey: boolean;
  requiresApiKey: boolean;
  priority: number;
  limits: ChatbotProviderLimits;
  allowPersonalData: boolean;
};

export type RoutingSettings = {
  routingMode: ChatbotRoutingMode;
  pinnedProviderId: string;
  pinnedFallback: boolean;
  quotaThreshold: number;
};

export type SkipReason = "disabled" | "no_api_key" | "invalid_key" | "cooldown" | "quota" | "personal_data";

export type RoutingDecision = {
  order: string[];
  skipped: { id: string; reason: SkipReason }[];
};

/** Highest share (0…1+) of any configured quota that is used up. */
export function quotaShareUsed(limits: ChatbotProviderLimits, usage: ProviderUsage): number {
  const shares = [
    limits.rpm > 0 ? usage.requestsThisMinute / limits.rpm : 0,
    limits.rpd > 0 ? usage.requestsToday / limits.rpd : 0,
    limits.tpd > 0 ? usage.tokensToday / limits.tpd : 0,
  ];
  return Math.max(...shares);
}

/**
 * Orders the providers to try for one chat request, by availability and use.
 * Unavailable ones are dropped (with the reason, for the dashboard):
 * disabled, missing/invalid key, cooling down after errors, near a free-tier
 * quota, or not allowed to see a logged-in user's personal data.
 */
export function routeProviders(input: {
  providers: RoutableProvider[];
  settings: RoutingSettings;
  usage: Map<string, ProviderUsage>;
  health: Map<string, ProviderHealth>;
  carriesPersonalData: boolean;
  roundRobinCounter: number;
}): RoutingDecision {
  const { providers, settings, usage, health } = input;
  const skipped: RoutingDecision["skipped"] = [];
  const eligible: RoutableProvider[] = [];

  for (const provider of providers) {
    const state = health.get(provider.id);
    const used = usage.get(provider.id);
    let reason: SkipReason | null = null;
    if (!provider.enabled) reason = "disabled";
    else if (provider.requiresApiKey && !provider.hasApiKey) reason = "no_api_key";
    else if (state?.state === "invalid_key") reason = "invalid_key";
    else if (state?.state === "cooldown") reason = "cooldown";
    else if (input.carriesPersonalData && !provider.allowPersonalData) reason = "personal_data";
    else if (used && quotaShareUsed(provider.limits, used) >= settings.quotaThreshold) reason = "quota";
    if (reason) skipped.push({ id: provider.id, reason });
    else eligible.push(provider);
  }

  const byPriority = [...eligible].sort((a, b) => a.priority - b.priority || a.label.localeCompare(b.label));
  let ordered: RoutableProvider[];

  switch (settings.routingMode) {
    case "least_used": {
      const share = (provider: RoutableProvider) => {
        const used = usage.get(provider.id);
        return used ? quotaShareUsed(provider.limits, used) : 0;
      };
      // Providers without quotas compare by requests today, after metered ones at 0%.
      ordered = [...byPriority].sort((a, b) => {
        const diff = share(a) - share(b);
        if (Math.abs(diff) > 1e-9) return diff;
        return (usage.get(a.id)?.requestsToday ?? 0) - (usage.get(b.id)?.requestsToday ?? 0);
      });
      break;
    }
    case "round_robin": {
      const n = byPriority.length;
      const start = n ? ((input.roundRobinCounter % n) + n) % n : 0;
      ordered = [...byPriority.slice(start), ...byPriority.slice(0, start)];
      break;
    }
    case "pinned": {
      const pinned = byPriority.find((provider) => provider.id === settings.pinnedProviderId);
      const rest = byPriority.filter((provider) => provider.id !== settings.pinnedProviderId);
      ordered = settings.pinnedFallback ? [...(pinned ? [pinned] : []), ...rest] : pinned ? [pinned] : [];
      break;
    }
    default:
      ordered = byPriority;
  }

  return { order: ordered.map((provider) => provider.id), skipped };
}
