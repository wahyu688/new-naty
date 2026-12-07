"use client";
import { useCallback, useEffect, useState } from "react";
import d from "../dash.module.css";
import a from "./agent.module.css";
import Activity from "./Activity";
import Campaigns from "./Campaigns";
import Leads from "./Leads";
import Outreach from "./Outreach";
import Overview from "./Overview";
import { AgentContext, type Filter, type View } from "./parts";

const VIEWS: [View, string][] = [["overview", "Overview"], ["leads", "Leads"], ["campaigns", "Campaigns"], ["outreach", "Outreach"], ["activity", "Activity"]];

// #agent/<view>/<id> keeps your place on refresh, like the other sections.
function readHash(): { view: View; id: string | null } {
  const [, view, id] = location.hash.slice(1).split("/");
  return { view: VIEWS.some(([v]) => v === view) ? (view as View) : "overview", id: id || null };
}

/**
 * The acquisition agent: finds businesses, researches and scores them, drafts
 * outreach. Nothing is sent without a person approving it here first.
 */
export default function Agent({ signedOut, pending, refreshCounts }: { signedOut: () => void; pending: number; refreshCounts: () => void }) {
  const [nav, setNav] = useState<{ view: View; id: string | null; filter: Filter }>({ view: "overview", id: null, filter: {} });

  useEffect(() => {
    const read = () => setNav((n) => ({ ...readHash(), filter: n.filter }));
    read();
    addEventListener("hashchange", read);
    return () => removeEventListener("hashchange", read);
  }, []);

  const open = useCallback((view: View, id: string | null = null, filter: Filter = {}) => {
    setNav({ view, id, filter });
    history.replaceState(null, "", `#agent/${view}${id ? `/${id}` : ""}`);
    document.querySelector("main")?.scrollTo?.({ top: 0 });
    window.scrollTo({ top: 0 });
  }, []);

  const ctx = { open, signedOut, refreshCounts };
  const props = { id: nav.id, filter: nav.filter };

  return (
    <AgentContext.Provider value={ctx}>
      <div className={a.agent}>
        <header className={a.head}>
          <div className={a.headRow}>
            <h1 className={d.h1}>Agent</h1>
            <span className={d.faint}>Finds and qualifies clients. Every message waits for your approval.</span>
          </div>
          <nav className={a.subnav} aria-label="Agent">
            {VIEWS.map(([v, label]) => (
              <button key={v} type="button" aria-current={nav.view === v ? "page" : undefined} onClick={() => open(v)}>
                {label}
                {v === "outreach" && pending > 0 && <span className={d.count} aria-label={`${pending} waiting for approval`}>{pending}</span>}
              </button>
            ))}
          </nav>
        </header>
        <div className={a.body}>
          {nav.view === "overview" ? <Overview />
            : nav.view === "leads" ? <Leads key={JSON.stringify(nav.filter)} {...props} />
            : nav.view === "campaigns" ? <Campaigns {...props} />
            : nav.view === "outreach" ? <Outreach key={JSON.stringify(nav.filter)} {...props} />
            : <Activity key={JSON.stringify(nav.filter)} {...props} />}
        </div>
      </div>
    </AgentContext.Provider>
  );
}
