"use client";
import { useCallback, useEffect, useState } from "react";
import { Logo } from "@/components/Nav";
import type { Member, Project } from "@/lib/content";
import type { Inquiry, InvoiceRecord } from "@/lib/db";
import d from "./dash.module.css";
import Agent from "./agent/Agent";
import Inquiries from "./Inquiries";
import Invoices from "./Invoices";
import Members from "./Members";
import Overview from "./Overview";
import Projects from "./Projects";
import { api, ErrorBox, Unauthorized } from "./ui";

export type Data = { inquiries: Inquiry[]; projects: Project[]; members: Member[]; invoices: InvoiceRecord[] };
type Session = { signedIn: boolean; connected: boolean; devOpen: boolean; passwordSet: boolean };
const SECTIONS = ["overview", "inquiries", "projects", "members", "invoices", "agent"] as const;
export type Section = (typeof SECTIONS)[number];

export default function Dashboard() {
  const [session, setSession] = useState<Session | null>(null);
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [section, setSection] = useState<Section>("overview");
  const [menuOpen, setMenuOpen] = useState(false);
  const [invoiceFrom, setInvoiceFrom] = useState<Inquiry | null>(null);
  const [focusInquiry, setFocusInquiry] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [inquiries, projects, members, invoices] = await Promise.all([
        api<Inquiry[]>("/api/inquiries"), api<Project[]>("/api/projects"), api<Member[]>("/api/members"), api<InvoiceRecord[]>("/api/invoices"),
      ]);
      setData({ inquiries, projects, members, invoices });
      setError(null);
    } catch (e) {
      if (e instanceof Unauthorized) return setSession((s) => (s ? { ...s, signedIn: false } : s));
      setError(e instanceof Error ? e.message : "Could not load the dashboard.");
    }
  }, []);

  // messages the agent drafted that wait for a person; quietly 0 when the agent is not connected
  const [agentPending, setAgentPending] = useState(0);
  const loadAgentPending = useCallback(() => {
    fetch("/api/agent/outreach?status=pending_approval&limit=1")
      .then((r) => (r.ok ? r.json() : null))
      .then((r) => setAgentPending(r?.pagination?.total ?? 0))
      .catch(() => setAgentPending(0));
  }, []);

  const checkSession = useCallback(
    () => api<Session>("/api/auth").then((s) => { setSession(s); if (s.signedIn) { load(); loadAgentPending(); } }).catch(() => setError("Could not reach the server.")),
    [load, loadAgentPending],
  );
  useEffect(() => { checkSession(); }, [checkSession]);

  // the section lives in the URL hash so a refresh keeps your place (the agent adds "/view/id" after its name)
  useEffect(() => {
    const read = () => { const h = location.hash.slice(1).split("/")[0] as Section; if (SECTIONS.includes(h)) setSection(h); };
    read();
    addEventListener("hashchange", read);
    return () => removeEventListener("hashchange", read);
  }, []);
  const go = (s: Section) => {
    setSection(s);
    history.replaceState(null, "", `#${s}`);
    setMenuOpen(false);
    if (s === "agent") loadAgentPending();
  };

  if (!session) return error ? <div className={d.login}><ErrorBox title="Dashboard unavailable" error={error} retry={checkSession} /></div> : null;
  if (!session.signedIn) return <Login session={session} onDone={checkSession} />;

  const unread = data?.inquiries.filter((i) => !i.is_read).length ?? 0;
  const ctx = { data: data!, reload: load, sample: !session.connected, go };

  return (
    <div className={d.shell}>
      <div className={d.mobileTop}>
        <Logo />
        <button type="button" className="btn btn-outline btn-sm" onClick={() => setMenuOpen(true)}>Menu{unread ? ` · ${unread}` : ""}</button>
      </div>
      <nav className={d.nav} aria-label="Dashboard" data-open={menuOpen}>
        <div className={d.navLogo}><Logo /></div>
        {SECTIONS.map((s) => (
          <button key={s} type="button" className={d.navItem} aria-current={section === s ? "page" : undefined} onClick={() => go(s)}>
            {s[0].toUpperCase() + s.slice(1)}
            {s === "inquiries" && unread > 0 && <span className={d.count} aria-label={`${unread} unread`}>{unread}</span>}
            {s === "agent" && agentPending > 0 && <span className={d.count} aria-label={`${agentPending} messages waiting for approval`}>{agentPending}</span>}
          </button>
        ))}
        {menuOpen && <button type="button" className={d.navItem} onClick={() => setMenuOpen(false)}>Close menu</button>}
        <div className={d.account}>
          <button type="button" className={d.textBtn} onClick={() => api("/api/auth", "DELETE").then(checkSession)}>Sign out</button>
        </div>
      </nav>
      <main className={d.main}>
        {/* the agent has its own server and data, so it works even when the dashboard's own data does not load */}
        {section === "agent" ? (
          <Agent pending={agentPending} refreshCounts={loadAgentPending} signedOut={() => setSession((s) => (s ? { ...s, signedIn: false } : s))} />
        ) : error ? (
          <ErrorBox title="Could not load the dashboard" error={error} retry={load} />
        ) : !data ? (
          <div aria-busy="true" aria-label="Loading">{[80, 60, 72, 50, 66].map((w, i) => <div key={i} className={d.skeleton} style={{ width: `${w}%` }} />)}</div>
        ) : section === "overview" ? (
          <Overview {...ctx} openInquiry={(id) => { setFocusInquiry(id); go("inquiries"); }} />
        ) : section === "inquiries" ? (
          <Inquiries {...ctx} focus={focusInquiry} createInvoice={(i) => { setInvoiceFrom(i); go("invoices"); }} />
        ) : section === "projects" ? (
          <Projects {...ctx} />
        ) : section === "members" ? (
          <Members {...ctx} />
        ) : (
          <Invoices {...ctx} from={invoiceFrom} clearFrom={() => setInvoiceFrom(null)} />
        )}
      </main>
    </div>
  );
}

export type Ctx = { data: Data; reload: () => Promise<void>; sample: boolean; go: (s: Section) => void };

function Login({ session, onDone }: { session: Session; onDone: () => void }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const locked = !session.passwordSet && !session.devOpen;
  return (
    <main className={d.login}>
      <form
        className={d.loginCard}
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError("");
          try { await api("/api/auth", "POST", { password: new FormData(e.currentTarget).get("password") }); onDone(); }
          catch (err) { setError(err instanceof Error ? err.message : "Could not sign in."); }
          finally { setBusy(false); }
        }}
      >
        <Logo />
        <h1 className={d.h1}>Dashboard</h1>
        {locked ? (
          <p className={d.muted}>Sign-in is off until DASHBOARD_PASSWORD is set on the server.</p>
        ) : (
          <>
            <label className={d.field}>
              <span className={d.label}>Team password</span>
              <input className={d.input} name="password" type="password" autoComplete="current-password" required autoFocus aria-invalid={Boolean(error) || undefined} />
            </label>
            {error && <p className={d.danger} role="alert">{error}</p>}
            <button className="btn btn-primary" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
            {session.devOpen && <p className={d.note}>Local preview: DASHBOARD_PASSWORD is not set, so any password works here. Production refuses to sign in without it.</p>}
          </>
        )}
      </form>
    </main>
  );
}
