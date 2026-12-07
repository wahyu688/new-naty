import "server-only";

/**
 * Server-side client for the NATY acquisition agent (a separate Express service).
 * AGENT_API_KEY lets its holder run AI research and send e-mail, so it stays on
 * this server: the browser only ever talks to /api/agent, which checks the
 * dashboard session first.
 */

const baseUrl = process.env.AGENT_API_URL?.replace(/\/+$/, "") ?? "";
const apiKey = process.env.AGENT_API_KEY ?? "";
export const agentConnected = Boolean(baseUrl && apiKey);

// Each allowed call: method, path pattern, and how long the agent may take.
const ID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const ROUTES: [string, RegExp, number][] = [
  ["GET", /^analytics$/, 20],
  ["GET", /^health\/integrations$/, 30],
  ["GET", /^leads$/, 20],
  ["GET", new RegExp(`^leads/${ID}$`), 20],
  ["POST", new RegExp(`^leads/${ID}/analyze$`), 20],
  ["POST", new RegExp(`^leads/${ID}/generate-outreach$`), 120],
  ["POST", new RegExp(`^leads/${ID}/communication$`), 20],
  ["GET", /^campaigns$/, 20],
  ["POST", /^campaigns$/, 20],
  ["GET", /^campaigns\/industries$/, 20],
  ["GET", new RegExp(`^campaigns/${ID}$`), 20],
  ["PATCH", new RegExp(`^campaigns/${ID}$`), 20],
  ["POST", new RegExp(`^campaigns/${ID}/(activate|pause|resume|complete|archive)$`), 20],
  ["POST", /^agents\/discover$/, 30],
  ["GET", /^agents\/runs$/, 20],
  ["GET", new RegExp(`^agents/runs/${ID}$`), 20],
  ["GET", /^outreach$/, 20],
  ["GET", /^outreach\/sending$/, 20],
  ["GET", new RegExp(`^outreach/${ID}$`), 20],
  ["PATCH", new RegExp(`^outreach/${ID}$`), 20],
  ["POST", new RegExp(`^outreach/${ID}/(approve|reject|mark-sent)$`), 20],
  // SMTP connect, login and data timeouts add up to about a minute
  ["POST", new RegExp(`^outreach/${ID}/send$`), 90],
];

export type AgentResult = { status: number; body: unknown };
const failure = (status: number, code: string, error: string): AgentResult => ({ status, body: { error, code } });

export async function callAgent(method: string, path: string, search: string, body?: unknown): Promise<AgentResult> {
  if (!agentConnected) return failure(503, "AGENT_NOT_CONFIGURED", "The agent is not connected. Set AGENT_API_URL and AGENT_API_KEY on the server.");
  const route = ROUTES.find(([m, pattern]) => m === method && pattern.test(path));
  if (!route) return failure(404, "NOT_FOUND", "Unknown agent route.");

  let res: Response;
  try {
    res = await fetch(`${baseUrl}/api/${path}${search}`, {
      method,
      headers: { "x-api-key": apiKey, accept: "application/json", ...(body === undefined ? {} : { "content-type": "application/json" }) },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(route[2] * 1000),
    });
  } catch (e) {
    const timeout = e instanceof Error && e.name === "TimeoutError";
    return timeout
      ? failure(504, "AGENT_TIMEOUT", "The agent did not answer in time. Reload to see whether the action went through before trying again.")
      : failure(503, "AGENT_UNREACHABLE", "The agent server cannot be reached. Check that it is running.");
  }

  const payload = (await res.json().catch(() => null)) as { error?: { code?: string; message?: string; details?: unknown } } | null;
  if (res.ok) return { status: res.status, body: payload ?? {} };
  // A rejected agent key is a server setup problem, not an expired dashboard session.
  if (res.status === 401 || res.status === 403) return failure(502, "AGENT_AUTH_FAILED", "The agent rejected AGENT_API_KEY. Check that it matches the agent's INTERNAL_API_KEY.");
  const e = payload?.error ?? {};
  return { status: res.status, body: { error: e.message ?? `The agent returned HTTP ${res.status}.`, code: e.code ?? "AGENT_ERROR", details: e.details } };
}
