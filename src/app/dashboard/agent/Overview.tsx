"use client";
import d from "../dash.module.css";
import a from "./agent.module.css";
import { agentApi, AGENT_LABEL, country, fmtAgo, RUN_STATUS, type Lead, type Page, type Run, type Sending, type Summary } from "./lib";
import { LoadError, ScoreLine, Skeleton, Tag, useAgent, useLoad, type Filter, type View } from "./parts";

type Task = { tone?: "urgent" | "problem"; title: string; text: string; action: string; view: View; filter?: Filter };

function tasks(s: Summary): Task[] {
  const lead = s.leads.by_status ?? {};
  const draft = s.outreach?.drafts_by_status ?? {};
  const list: Task[] = [];
  if (!s.campaigns.total) list.push({ tone: "urgent", title: "Create the first campaign", text: "Pick a country, cities and industries to search.", action: "New campaign", view: "campaigns", filter: { new: "1" } });
  else if (!s.campaigns.by_status.active) list.push({ tone: "urgent", title: "No campaign is active", text: "Activate a campaign so the agent can look for leads.", action: "Campaigns", view: "campaigns" });
  if (draft.pending_approval) list.push({ tone: "urgent", title: `Approve ${draft.pending_approval} message${draft.pending_approval > 1 ? "s" : ""}`, text: "Read, edit if needed, then approve or reject.", action: "Review", view: "outreach", filter: { status: "pending_approval" } });
  if (draft.approved) list.push({ tone: "urgent", title: `Send ${draft.approved} approved message${draft.approved > 1 ? "s" : ""}`, text: "Send by automatic e-mail when it is on, or send it yourself and mark it sent.", action: "Send", view: "outreach", filter: { status: "approved" } });
  if (draft.failed) list.push({ tone: "problem", title: `${draft.failed} e-mail${draft.failed > 1 ? "s" : ""} may not have gone out`, text: "Check the sender's Sent folder, then mark it sent or send again.", action: "Check", view: "outreach", filter: { status: "failed" } });
  if (lead.qualified) list.push({ title: `${lead.qualified} qualified lead${lead.qualified > 1 ? "s" : ""} not contacted yet`, text: "Open a lead, check its score, then write a draft.", action: "Leads", view: "leads", filter: { status: "qualified", sort: "score" } });
  if (lead.new) list.push({ title: `${lead.new} new lead${lead.new > 1 ? "s" : ""} not analyzed`, text: "Analysis checks the website, researches the business and scores it.", action: "Leads", view: "leads", filter: { status: "new" } });
  if (lead.contacted) list.push({ title: `${lead.contacted} lead${lead.contacted > 1 ? "s" : ""} waiting for a reply`, text: "When someone replies, books a meeting or opts out, record it on the lead.", action: "Leads", view: "leads", filter: { status: "contacted" } });
  const failed = s.agent_runs_7d.by_status.failed ?? 0;
  if (failed) list.push({ tone: "problem", title: `${failed} agent run${failed > 1 ? "s" : ""} failed this week`, text: "Usually the free AI quota ran out or the model was busy. Open the log, then retry.", action: "Activity", view: "activity", filter: { status: "failed" } });
  return list;
}

function delta(current: number, previous: number) {
  if (!previous) return current ? { text: "new", cls: a.up } : null;
  const pct = Math.round(((current - previous) / previous) * 100);
  return { text: pct === 0 ? "0%" : `${pct > 0 ? "+" : ""}${pct}%`, cls: pct > 0 ? a.up : pct < 0 ? a.down : "" };
}

export default function Overview() {
  const { open } = useAgent();
  const summary = useLoad(() => agentApi<{ data: Summary }>("analytics").then((r) => r.data), []);
  const top = useLoad(() => agentApi<Page<Lead>>("leads", { query: { status: "qualified", sort: "score", order: "desc", limit: 5 } }), []);
  const runs = useLoad(() => agentApi<Page<Run>>("agents/runs", { query: { limit: 6 } }), [], (r) => r.data.some((x) => x.status === "running"));
  const sending = useLoad(() => agentApi<{ data: Sending }>("outreach/sending").then((r) => r.data), []);

  if (summary.error) return <div className={a.pad}><LoadError error={summary.error} retry={summary.reload} title="Could not load the agent" /></div>;
  if (!summary.data) return <div className={a.pad}><Skeleton /></div>;

  const s = summary.data;
  const lead = s.leads.by_status ?? {};
  const draft = s.outreach?.drafts_by_status ?? {};
  const list = tasks(s);
  const p = s.period;
  const max = Math.max(1, ...(p?.daily.map((x) => x.leads) ?? [0]));

  const kpis: [string, number, string, () => void][] = [
    ["Leads", s.leads.total, `${lead.new ?? 0} not analyzed`, () => open("leads")],
    ["Qualified", lead.qualified ?? 0, "score passed the campaign minimum", () => open("leads", null, { status: "qualified", sort: "score" })],
    ["Needs approval", draft.pending_approval ?? 0, `${draft.approved ?? 0} approved, not sent`, () => open("outreach", null, { status: "pending_approval" })],
    ["Active campaigns", s.campaigns.by_status.active ?? 0, `of ${s.campaigns.total}`, () => open("campaigns")],
  ];

  return (
    <div className={a.overview}>
      <section className={a.overviewMain} aria-label="Pipeline">
        <div className={a.kpis}>
          {kpis.map(([label, value, sub, go]) => (
            <button key={label} type="button" className={a.kpiCell} onClick={go}>
              <span className={d.kpiLabel}>{label}</span>
              <span className={a.kpiNumber}>{value.toLocaleString("en-GB")}</span>
              <span className={d.faint}>{sub}</span>
            </button>
          ))}
        </div>

        <div className={a.stack}>
          <h2 className={a.h2}>Needs attention</h2>
          {list.length ? (
            <ul className={a.tasks}>
              {list.map((t) => (
                <li key={t.title} className={a.task} data-tone={t.tone}>
                  <span className={a.taskDot} aria-hidden="true" />
                  <div><strong>{t.title}</strong><p>{t.text}</p></div>
                  <button type="button" className={`btn btn-sm ${t.tone === "urgent" ? "btn-primary" : "btn-outline"}`} onClick={() => open(t.view, null, t.filter)}>{t.action}</button>
                </li>
              ))}
            </ul>
          ) : (
            <p className={d.muted}>All clear. Search an active campaign for new leads to keep the pipeline full.</p>
          )}
        </div>

        {p && (
          <div className={a.stack}>
            <div className={a.blockHead}>
              <h2 className={a.h2}>Last 30 days</h2>
              <span className={d.faint}>compared with the 30 days before</span>
            </div>
            <div className={a.kpis}>
              {([["Leads found", "leads"], ["Messages sent", "sent"], ["Replies", "replied"], ["Meetings", "meetings"]] as const).map(([label, key]) => {
                const ch = delta(p.totals.current[key], p.totals.previous[key]);
                return (
                  <div key={key} className={a.kpiCell}>
                    <span className={d.kpiLabel}>{label}</span>
                    <span className={a.kpiNumber}>{p.totals.current[key]}{ch && <span className={`${a.delta} ${ch.cls}`}>{ch.text}</span>}</span>
                  </div>
                );
              })}
            </div>
            <div className={a.bars} role="img" aria-label={`Leads found per day, last 30 days: ${p.totals.current.leads} in total`}>
              {p.daily.map((x) => <span key={x.date} data-on={x.leads > 0} style={{ height: `${(x.leads / max) * 100}%` }} title={`${x.date}: ${x.leads}`} />)}
            </div>
            <span className={d.faint}>Leads found per day</span>
          </div>
        )}
      </section>

      <aside className={a.side} aria-label="Agent status">
        <div className={a.stack}>
          <p className={d.kpiLabel}>Automatic e-mail</p>
          {sending.data ? (
            sending.data.available ? (
              <>
                <p className={a.kpiNumber} style={{ fontSize: 28 }}>{sending.data.remaining}<span className={d.faint} style={{ fontSize: 14, fontWeight: 400 }}>left today of {sending.data.daily_limit}</span></p>
                <p className={a.small}>From {sending.data.from}. Each send is a separate click after approval.</p>
              </>
            ) : (
              <p className={d.muted}>Off. Approved messages are sent by hand and marked as sent.</p>
            )
          ) : <span className={a.small}>…</span>}
        </div>

        <div className={a.stack}>
          <p className={d.kpiLabel}>Top qualified leads</p>
          {top.data?.data.length ? (
            <ul className={a.items}>
              {top.data.data.map((l) => (
                <li key={l.id}>
                  <button type="button" className={a.linkBtn} onClick={() => open("leads", l.id)}>{l.business_name}</button>
                  <span className={a.small}>{[l.city, country(l.country_code)].filter(Boolean).join(", ")}</span>
                  <ScoreLine value={l.latest_score} />
                </li>
              ))}
            </ul>
          ) : <p className={a.small}>Leads land here once they are analyzed and pass the campaign&apos;s minimum score.</p>}
        </div>

        <div className={a.stack}>
          <p className={d.kpiLabel}>Recent agent work</p>
          {runs.data?.data.length ? (
            <ul className={a.items}>
              {runs.data.data.map((r) => (
                <li key={r.id}>
                  <span className={a.inline} style={{ justifyContent: "space-between" }}>
                    <button type="button" className={a.linkBtn} onClick={() => open("activity", r.id)}>{AGENT_LABEL[r.agent_name] ?? r.agent_name}</button>
                    <Tag map={RUN_STATUS} value={r.status} />
                  </span>
                  <span className={a.small}>{fmtAgo(r.started_at)}{r.error?.message ? ` · ${r.error.message}` : ""}</span>
                </li>
              ))}
            </ul>
          ) : <p className={a.small}>Nothing yet.</p>}
        </div>
      </aside>
    </div>
  );
}
