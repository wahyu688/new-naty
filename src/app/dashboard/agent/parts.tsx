"use client";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import d from "../dash.module.css";
import { Unauthorized } from "../ui";
import a from "./agent.module.css";
import { AgentError, errorText, isWebUrl, host, savedReviewer, saveReviewer, type Tone } from "./lib";

export type View = "overview" | "leads" | "campaigns" | "outreach" | "activity";
export type Filter = Record<string, string>;
type AgentCtx = { open: (view: View, id?: string | null, filter?: Filter) => void; signedOut: () => void; refreshCounts: () => void };
export const AgentContext = createContext<AgentCtx>({ open: () => {}, signedOut: () => {}, refreshCounts: () => {} });
export const useAgent = () => useContext(AgentContext);

/**
 * Loads one agent resource. `poll` re-fetches every few seconds while it returns
 * true (a lead analysis or a search is running); a 401 hands back to sign-in.
 */
export function useLoad<T>(fetcher: () => Promise<T>, deps: unknown[], poll?: (data: T) => boolean) {
  const { signedOut } = useAgent();
  const [state, setState] = useState<{ data: T | null; error: unknown; loading: boolean }>({ data: null, error: null, loading: true });
  const seq = useRef(0);
  const reload = useCallback(async () => {
    const id = ++seq.current;
    setState((s) => ({ ...s, loading: true }));
    try {
      const data = await fetcher();
      if (id === seq.current) setState({ data, error: null, loading: false });
    } catch (e) {
      if (e instanceof Unauthorized) return signedOut();
      if (id === seq.current) setState((s) => ({ ...s, error: e, loading: false }));
    }
  }, deps); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    setState({ data: null, error: null, loading: true });
    reload();
  }, [reload]);

  const polling = state.data !== null && poll ? poll(state.data) : false;
  useEffect(() => {
    if (!polling) return;
    const t = setInterval(() => { if (document.visibilityState === "visible") reload(); }, 5000);
    return () => clearInterval(t);
  }, [polling, reload]);

  return { ...state, reload, polling };
}

/** Runs an action, keeps its error, and reports a sign-out instead of an error. */
export function useAction() {
  const { signedOut } = useAgent();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const run = async <T,>(name: string, fn: () => Promise<T>): Promise<T | undefined> => {
    setBusy(name); setError(null);
    try { return await fn(); }
    catch (e) { if (e instanceof Unauthorized) signedOut(); else setError(e); return undefined; }
    finally { setBusy(null); }
  };
  return { busy, error, setError, run };
}

export function Tag({ map, value, tone, children }: { map?: Record<string, [string, Tone]>; value?: string | null; tone?: Tone; children?: React.ReactNode }) {
  const [label, t] = map && value ? map[value] ?? [value, "plain" as Tone] : [children, tone ?? "plain"];
  return <span className={`${a.tag} ${t === "plain" ? "" : a[t]}`}>{label}</span>;
}

export function Meter({ value, max = 100, label }: { value: number; max?: number; label?: string }) {
  const ratio = Math.max(0, Math.min(1, max ? value / max : 0));
  return (
    <span className={a.meter} role="meter" aria-valuemin={0} aria-valuemax={max} aria-valuenow={value} aria-label={label ?? `${value} of ${max}`}>
      <span style={{ transform: `scaleX(${ratio})` }} />
    </span>
  );
}

export function ScoreLine({ value }: { value: number | null }) {
  if (value === null || value === undefined) return <span className={a.small}>Not scored</span>;
  return (
    <span className={a.score}>
      <Meter value={value} label={`Score ${value} of 100`} />
      <span className={a.scoreNum}>{value}</span>
    </span>
  );
}

/** Links built from map data, web pages or AI output: only http(s) becomes a link. */
export function Out({ href, children }: { href: string | null | undefined; children?: React.ReactNode }) {
  if (!href) return null;
  if (!isWebUrl(href)) return <span>{children ?? href}</span>;
  return <a className={a.out} href={href} target="_blank" rel="noopener noreferrer nofollow">{children ?? host(href)}</a>;
}

export function Notice({ tone, children }: { tone?: "bad" | "warn" | "good"; children: React.ReactNode }) {
  const cls = tone === "bad" ? a.noticeBad : tone === "warn" ? a.noticeWarn : tone === "good" ? a.noticeGood : "";
  return <div className={`${a.notice} ${cls}`} role={tone === "bad" ? "alert" : undefined}>{children}</div>;
}

const SETUP_CODES = new Set(["AGENT_NOT_CONFIGURED", "AGENT_UNREACHABLE", "AGENT_AUTH_FAILED"]);

/** Load failures: setup problems get the steps to fix them, the rest a retry. */
export function LoadError({ error, retry, title = "Could not load this" }: { error: unknown; retry: () => void; title?: string }) {
  const code = error instanceof AgentError ? error.code : "";
  if (SETUP_CODES.has(code)) {
    return (
      <div className={d.connect}>
        <p className={d.emptyTitle}>{code === "AGENT_NOT_CONFIGURED" ? "The agent is not connected yet" : code === "AGENT_UNREACHABLE" ? "The agent server is not answering" : "The agent rejected this dashboard"}</p>
        <p>{errorText(error)}</p>
        <p>
          The agent runs as its own server (the natyAGENT backend). Set <code>AGENT_API_URL</code> to its address and <code>AGENT_API_KEY</code> to its{" "}
          <code>INTERNAL_API_KEY</code> in this site&apos;s <code>.env.local</code>, then restart. Both stay on the server; the browser never sees them.
        </p>
        <button type="button" className="btn btn-outline btn-sm" onClick={retry}>Try again</button>
      </div>
    );
  }
  return (
    <div className={d.errorBox} role="alert">
      <p className={d.emptyTitle}>{title}</p>
      <p className={d.muted}>{errorText(error)}</p>
      <button type="button" className="btn btn-outline btn-sm" onClick={retry}>Try again</button>
    </div>
  );
}

export function Skeleton() {
  return <div aria-busy="true" aria-label="Loading">{[70, 52, 64, 40].map((w, i) => <div key={i} className={d.skeleton} style={{ width: `${w}%` }} />)}</div>;
}

export function ErrorLine({ error }: { error: unknown }) {
  if (!error) return null;
  return <p className={d.danger} role="alert">{errorText(error)}</p>;
}

/** Name recorded with approvals and sends; the team password has no names. */
export function ReviewerField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <label className={d.field}>
      <span className={d.label}>Your name<span className={d.faint}>recorded with this decision</span></span>
      <input className={d.input} value={value} maxLength={120} required autoComplete="name" onChange={(e) => onChange(e.target.value)} placeholder="e.g. Wahyu" />
    </label>
  );
}

export function useReviewer() {
  // the agent views render only in the browser (after the session check), so localStorage is there
  const [name, setName] = useState(savedReviewer);
  const remember = () => { if (name.trim()) saveReviewer(name.trim()); };
  return { name, setName, remember };
}

export function CopyButton({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className="btn btn-outline btn-sm"
      onClick={() => navigator.clipboard?.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1600); })}
    >
      {done ? "Copied" : label}
    </button>
  );
}

export function Steps({ labels, current }: { labels: string[]; current: number }) {
  return (
    <ol className={a.steps} aria-label="Progress">
      {labels.map((label, i) => (
        <li key={label} data-state={i < current ? "done" : i === current ? "current" : undefined} aria-current={i === current ? "step" : undefined}>
          {i < current ? "✓ " : ""}{label}
        </li>
      ))}
    </ol>
  );
}
