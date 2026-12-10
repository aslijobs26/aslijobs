/**
 * Allow-list presenters for the public MCP server. Only fields that the public
 * website shows to a logged-out visitor are returned; anything not listed here
 * (internal ids, recruiter contact, moderation or payment state) never leaves.
 */

const MAX_SUMMARY_DESCRIPTION = 280;
const MAX_DETAIL_DESCRIPTION = 2_000;

const ENTITIES: Record<string, string> = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#39;": "'",
  "&apos;": "'",
  "&nbsp;": " ",
};

/** Job descriptions are employer-written HTML; AI clients get plain text. */
export function htmlToPlainText(html: string): string {
  return html
    .replace(/<\s*(script|style)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, " ")
    .replace(/<\s*br\s*\/?>/gi, "\n")
    .replace(/<\s*li[^>]*>/gi, "\n- ")
    .replace(/<\s*\/\s*(p|div|ul|ol|h[1-6])\s*>/gi, "\n")
    .replace(/<[^>]*>/g, " ")
    .replace(/&(amp|lt|gt|quot|#39|apos|nbsp);/g, (match) => ENTITIES[match] ?? match)
    .replace(/[ \t\f\v]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{2,}/g, "\n")
    .trim();
}

export function truncateText(text: string, max: number): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max).trimEnd()}…`;
}

function formatRupees(value: number): string {
  return `₹${Math.round(value).toLocaleString("en-IN")}`;
}

export function formatSalary(job: {
  fixedSalary?: number | null;
  minimumSalary?: number | null;
  maximumSalary?: number | null;
  salaryPeriod?: string | null;
}): string | null {
  const period = job.salaryPeriod === "per-year" ? "per year" : "per month";
  if (typeof job.fixedSalary === "number" && job.fixedSalary > 0) {
    return `${formatRupees(job.fixedSalary)} ${period}`;
  }
  const min = typeof job.minimumSalary === "number" && job.minimumSalary > 0 ? job.minimumSalary : null;
  const max = typeof job.maximumSalary === "number" && job.maximumSalary > 0 ? job.maximumSalary : null;
  if (min && max) return `${formatRupees(min)} – ${formatRupees(max)} ${period}`;
  if (min) return `From ${formatRupees(min)} ${period}`;
  if (max) return `Up to ${formatRupees(max)} ${period}`;
  return null;
}

const EXPERIENCE_LABELS: Record<string, string> = {
  fresher: "Fresher",
  "6_month": "6 months",
  "1_year": "1 year",
  "2_year": "2 years",
  "3_year": "3 years",
  "4_year": "4 years",
  "5_year": "5 years",
  "6_year": "6 years",
  "10_year": "10+ years",
};

type LocationLike = { cityName?: unknown; city?: unknown; stateName?: unknown; state?: unknown };

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function formatLocations(job: Record<string, unknown>): string[] {
  const raw = Array.isArray(job.locations) ? (job.locations as LocationLike[]) : [];
  const rows = raw.length > 0 ? raw : [job as LocationLike];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const row of rows) {
    const label = [text(row.cityName) || text(row.city), text(row.stateName) || text(row.state)]
      .filter(Boolean)
      .join(", ");
    if (label && !seen.has(label)) {
      seen.add(label);
      out.push(label);
    }
  }
  return out;
}

export function publicJobUrl(frontendUrl: string, publicJobId: string): string {
  return `${frontendUrl.replace(/\/+$/, "")}/jobs/${encodeURIComponent(publicJobId)}`;
}

export type McpJobSummary = {
  jobId: string;
  title: string;
  company: string;
  locations: string[];
  salary: string | null;
  jobType: string;
  workMode: string;
  experience: string;
  vacancies: number;
  postedOn: string | null;
  summary: string;
  url: string;
};

export function presentJobSummary(job: Record<string, unknown>, frontendUrl: string): McpJobSummary {
  const jobId = text(job.jobId);
  return {
    jobId,
    title: text(job.jobTitle),
    company: text(job.companyName),
    locations: formatLocations(job),
    salary: formatSalary(job as Parameters<typeof formatSalary>[0]),
    jobType: text(job.jobType),
    workMode: text(job.workMode),
    experience: EXPERIENCE_LABELS[text(job.experience)] ?? text(job.experience),
    vacancies: Number(job.vacancies ?? 0) || 0,
    postedOn: text(job.publishedAt) ? text(job.publishedAt).slice(0, 10) : null,
    summary: truncateText(htmlToPlainText(text(job.description)), MAX_SUMMARY_DESCRIPTION),
    url: publicJobUrl(frontendUrl, jobId),
  };
}

export type McpJobDetail = McpJobSummary & {
  description: string;
  perks: string[];
  education: string[];
  languages: string[];
  gender: string[];
  age: string | null;
  walkIn: { address: string; from: string | null; to: string | null; time: string | null } | null;
  howToApply: string;
};

function textList(value: unknown): string[] {
  return Array.isArray(value) ? value.map((item) => text(item)).filter(Boolean) : [];
}

function dateOnly(value: unknown): string | null {
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  const raw = text(value);
  return raw ? raw.slice(0, 10) : null;
}

export function presentJobDetail(job: Record<string, unknown>, frontendUrl: string): McpJobDetail {
  const summary = presentJobSummary(job, frontendUrl);
  const minAge = Number(job.minimumAge ?? 0) || 0;
  const maxAge = Number(job.maximumAge ?? 0) || 0;
  const walkIn = job.walkInEnabled === true
    ? {
        address: text(job.interviewAddress),
        from: dateOnly(job.walkInStartDate),
        to: dateOnly(job.walkInEndDate),
        time: [text(job.walkInStartTime), text(job.walkInEndTime)].filter(Boolean).join(" – ") || null,
      }
    : null;
  return {
    ...summary,
    description: truncateText(htmlToPlainText(text(job.description)), MAX_DETAIL_DESCRIPTION),
    perks: textList(job.perks),
    education: textList(job.education),
    languages: textList(job.languages),
    gender: Array.isArray(job.gender) ? textList(job.gender) : text(job.gender) ? [text(job.gender)] : [],
    age: minAge || maxAge ? `${minAge || "any"}–${maxAge || "any"} years` : null,
    walkIn,
    howToApply: `Open ${summary.url} and tap Apply. Logging in with WhatsApp shows the recruiter's contact.`,
  };
}
