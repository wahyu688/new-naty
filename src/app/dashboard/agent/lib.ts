import { Unauthorized } from "../ui";

/* Talking to /api/agent (the server bridge) and the shapes it returns. */

export class AgentError extends Error {
  code: string;
  details: Record<string, unknown>;
  constructor(message: string, code = "AGENT_ERROR", details: unknown = {}) {
    super(message);
    this.code = code;
    this.details = (details && typeof details === "object" ? details : {}) as Record<string, unknown>;
  }
}

type Query = Record<string, string | number | undefined | null>;

export async function agentApi<T>(path: string, opts: { method?: string; body?: unknown; query?: Query } = {}): Promise<T> {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(opts.query ?? {})) if (v !== undefined && v !== null && v !== "") q.set(k, String(v));
  const res = await fetch(`/api/agent/${path}${q.size ? `?${q}` : ""}`, {
    method: opts.method ?? "GET",
    headers: opts.body === undefined ? undefined : { "Content-Type": "application/json" },
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
  if (res.status === 401) throw new Unauthorized("Sign in again.");
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new AgentError(data.error || "Something went wrong.", data.code, data.details);
  return data as T;
}

export const errorText = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong.");

export type Page<T> = { data: T[]; pagination: { limit: number; offset: number; total: number } };

export type Campaign = {
  id: string; name: string; description: string | null; status: string;
  target_country_code: string; target_cities: string[]; target_industries: string[];
  lead_limit: number; min_score: number; preferred_language: "id" | "en";
  created_at: string; updated_at: string;
};

export type Lead = {
  id: string; campaign_id: string | null; business_name: string; industry: string | null;
  country_code: string | null; city: string | null; address: string | null;
  website_url: string | null; public_email: string | null; public_phone: string | null;
  status: string; latest_score: number | null; priority: "high" | "medium" | "low" | null; discovered_at: string;
};

export type Fact = { fact: string; source_ref: string; source_url?: string | null };
export type Opportunity = { title: string; description: string; priority: string; naty_service: string; evidence_refs?: string[] };
export type Analysis = {
  id: string; created_at: string; model: string | null; confidence: string | null; summary: string | null; business_type: string | null;
  digital_presence?: { website_status?: string; website_notes?: string; social_profiles?: { url: string; network?: string }[]; other_listings?: { url: string; platform?: string }[] };
  recommended_services?: string[]; opportunities?: Opportunity[]; verified_facts?: Fact[];
  assumptions?: { assumption: string; confidence: string; basis: string }[]; data_gaps?: string[];
};
export type Finding = { id: string; title: string; severity: string; evidence: string };
export type Audit = {
  audited_at: string; url: string; final_url: string | null; is_reachable: boolean | null; http_status: number | null;
  uses_https: boolean | null; response_time_ms: number | null; error: string | null;
  performance_score: number | null; seo_score: number | null; accessibility_score: number | null;
  findings?: Finding[]; raw_result?: { signals?: { title?: string; platform?: string } };
};
export type Criterion = { points: number; max: number; explanation: string; basis: string; evidence?: string[] };
export type Score = {
  total_score: number; priority: string; created_at: string; model: string | null;
  reasoning?: { qualified?: boolean; min_score?: number; notes?: string; criteria?: Record<string, Criterion> };
};
export type Source = { id: string; source_type: string; source_url: string; retrieved_at: string; raw_data?: { title?: string; snippet?: string; query?: string } };
export type Log = {
  id: string; event_type: string; channel: string; direction: string; provider: string | null; recipient: string | null; occurred_at: string;
  details?: { recorded_by?: string; sent_by?: string; attempted_by?: string; note?: string; notes?: string; message?: string; delivered?: string; code?: string };
};
export type Suppressed = { reason: string; since?: string } | null;
export type Draft = {
  id: string; lead_id: string; channel: string; language: string; recipient: string | null; subject: string | null; body: string;
  status: string; generated_by_model: string | null; reviewed_by: string | null; reviewed_at: string | null;
  rejection_reason: string | null; sent_at: string | null; created_at: string;
  lead?: { id: string; business_name: string; city: string | null; country_code: string | null; website_url: string | null } | null;
  logs?: Log[]; suppressed?: Suppressed;
};
export type LeadDetail = Lead & {
  latest_analysis: Analysis | null; latest_website_audit: Audit | null; latest_score: Score | null; sources?: Source[];
  outreach?: { drafts: Draft[]; logs: Log[]; suppressed: Suppressed };
};
export type Run = {
  id: string; agent_name: string; status: string; started_at: string; finished_at: string | null; duration_ms: number | null;
  model?: string | null; input_tokens?: number | null; output_tokens?: number | null;
  campaign_id: string | null; lead_id: string | null;
  input?: { queries?: string[]; parent_run_id?: string } & Record<string, unknown>;
  output?: { totals?: { leads_created?: number; duplicates?: number }; total_score?: number; draft_id?: string; steps?: unknown[]; status?: string } & Record<string, unknown>;
  error?: { code?: string; message?: string } | null;
};
export type Summary = {
  leads: { total: number; by_status: Record<string, number>; average_score: number | null };
  campaigns: { total: number; by_status: Record<string, number> };
  outreach?: { drafts_by_status?: Record<string, number> };
  agent_runs_7d: { by_status: Record<string, number> };
  period?: { from: string; to: string; totals: { current: Totals; previous: Totals }; daily: { date: string; leads: number }[] };
};
type Totals = { leads: number; sent: number; replied: number; meetings: number };
export type Sending = {
  enabled: boolean; configured: boolean; available: boolean; from: string | null; sender_name?: string;
  daily_limit: number; min_days_between_messages: number; sent_last_24h: number; remaining: number; warnings: string[];
};
export type Industries = { industries: { id: string; en: string; aliases?: string[]; places: boolean }[]; starters: string[] };

/* labels */
export type Tone = "accent" | "good" | "warn" | "bad" | "muted" | "plain";
export const LEAD_STATUS: Record<string, [string, Tone]> = {
  new: ["New", "plain"], researching: ["Researching", "plain"], analyzed: ["Analyzed", "plain"], qualified: ["Qualified", "accent"],
  disqualified: ["Not a fit", "muted"], contacted: ["Contacted", "plain"], replied: ["Replied", "good"], meeting: ["Meeting", "good"],
  won: ["Won", "good"], lost: ["Lost", "muted"], archived: ["Archived", "muted"],
};
export const CAMPAIGN_STATUS: Record<string, [string, Tone]> = {
  draft: ["Draft", "plain"], active: ["Active", "accent"], paused: ["Paused", "warn"], completed: ["Completed", "muted"], archived: ["Archived", "muted"],
};
export const DRAFT_STATUS: Record<string, [string, Tone]> = {
  pending_approval: ["Needs approval", "warn"], approved: ["Approved", "accent"], sending: ["Sending", "plain"], sent: ["Sent", "good"],
  rejected: ["Rejected", "muted"], cancelled: ["Cancelled", "muted"], failed: ["Check delivery", "bad"],
};
export const RUN_STATUS: Record<string, [string, Tone]> = {
  queued: ["Queued", "plain"], running: ["Running", "accent"], succeeded: ["Done", "good"], failed: ["Failed", "bad"], cancelled: ["Cancelled", "muted"],
};
export const PRIORITY: Record<string, [string, Tone]> = { high: ["High", "accent"], medium: ["Medium", "warn"], low: ["Low", "muted"] };
export const SEVERITY: Record<string, [string, Tone]> = { high: ["High", "bad"], medium: ["Medium", "warn"], low: ["Low", "plain"], info: ["Info", "muted"] };
export const AGENT_LABEL: Record<string, string> = {
  lead_finder: "Lead finder", website_analyzer: "Website analyzer", business_researcher: "Business researcher",
  lead_scoring: "Lead scoring", outreach_generator: "Outreach writer", follow_up: "Follow-up", system: "Lead analysis",
};
export const CRITERIA: Record<string, string> = {
  website_opportunity: "Website opportunity", digital_potential: "Digital potential", service_fit: "NATY service fit",
  info_availability: "Public information", buying_potential: "Buying signals",
};
export const BASIS: Record<string, string> = { audit: "Audit", rule: "Rule", research: "Research", research_estimate: "Research estimate", ai: "AI + evidence" };
export const SERVICE: Record<string, string> = {
  company_profile_website: "Company profile website", landing_page: "Landing page", business_website: "Business website",
  interactive_website: "Interactive website", ecommerce_website: "E-commerce website", custom_web_application: "Custom web app",
  saas_application: "SaaS application", business_dashboard: "Business dashboard", internal_management_system: "Internal system", custom_software: "Custom software",
};
export const WEBSITE_STATUS: Record<string, string> = { none: "None found", unreachable: "Unreachable", basic: "Basic", adequate: "Adequate", strong: "Strong", unknown: "Unknown" };
export const SOURCE_TYPE: Record<string, string> = { geoapify: "Geoapify · OpenStreetMap", openstreetmap: "OpenStreetMap", tavily: "Web search (Tavily)", website: "Website", manual: "Manual", other: "Other" };
export const CHANNEL: Record<string, string> = { email: "Email", whatsapp: "WhatsApp", linkedin: "LinkedIn", other: "Other" };
export const EVENT: Record<string, string> = {
  sent: "Message sent", replied: "Replied", meeting_booked: "Meeting booked", opt_out: "Asked not to be contacted",
  bounced: "Bounced", note: "Note", delivered: "Delivered", opened: "Opened", failed: "Send failed",
};
export const SUPPRESSION: Record<string, string> = { opt_out: "opt-out", bounce: "bounce", complaint: "complaint", manual: "manual", legal: "legal" };
export const COUNTRIES: [string, string][] = [
  ["ID", "Indonesia"], ["SG", "Singapore"], ["MY", "Malaysia"], ["AU", "Australia"], ["US", "United States"],
  ["GB", "United Kingdom"], ["NZ", "New Zealand"], ["AE", "United Arab Emirates"], ["HK", "Hong Kong"], ["JP", "Japan"],
];
const countryNames = new Map(COUNTRIES);
export const country = (code: string | null) => (code ? countryNames.get(code) ?? code : "");

/* formatting */
export const fmtDateTime = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "—";
export function fmtAgo(iso: string | null) {
  if (!iso) return "—";
  const s = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  if (s < 30 * 86400) return `${Math.round(s / 86400)} d ago`;
  return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}
export const fmtDuration = (ms: number | null | undefined) =>
  ms === null || ms === undefined ? "—" : ms < 1000 ? `${ms} ms` : ms < 60000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.floor(ms / 60000)} min ${Math.round((ms % 60000) / 1000)} s`;
export const method = (model: string | null) =>
  !model ? "method not recorded" : model.startsWith("rules") ? "rules, no AI" : model === "demo" ? "demo data" : `AI (${model})`;
export const author = (model: string | null) =>
  !model ? "author not recorded" : model.startsWith("template") ? "evidence template, no AI" : `written by AI (${model})`;
export function host(url: string) {
  try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return url; }
}
export function isWebUrl(url: string | null | undefined): url is string {
  if (!url) return false;
  try { return ["http:", "https:"].includes(new URL(url).protocol); } catch { return false; }
}

/** What went wrong with an automatic send, in words a salesperson can act on. */
export function sendHint(details: { delivered?: unknown; code?: unknown; permanent?: unknown } = {}) {
  if (details.delivered === "unknown") return "The connection dropped while sending, so it is not certain the e-mail went out. Check the mailbox's Sent folder before trying again.";
  if (details.code === "EAUTH" || details.code === "ENOAUTH") return "The mail server refused the login. Check SMTP_USER and SMTP_PASSWORD on the agent server.";
  if (["EDNS", "ECONNECTION", "ETLS", "ETIMEDOUT"].includes(String(details.code))) return "The mail server could not be reached. Check SMTP_HOST, SMTP_PORT and SMTP_SECURE.";
  if (details.code === "EENVELOPE" && details.permanent) return "The receiving server rejected the address, so it probably does not exist. If so, record a bounce on the lead.";
  if (details.code === "EMESSAGE" && details.permanent) return "The server refused the message itself (for example as spam). Review the text and the sender's reputation.";
  return "The mail server refused the message.";
}

/** The person approving or sending, remembered in this browser (the team password has no names). */
export const REVIEWER_KEY = "naty-agent-reviewer";
export function savedReviewer() {
  try { return localStorage.getItem(REVIEWER_KEY) ?? ""; } catch { return ""; }
}
export function saveReviewer(name: string) {
  try { localStorage.setItem(REVIEWER_KEY, name); } catch { /* private mode: asked again next time */ }
}
