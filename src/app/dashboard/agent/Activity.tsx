"use client";
import { useState } from "react";
import d from "../dash.module.css";
import { Empty } from "../ui";
import a from "./agent.module.css";
import { agentApi, AGENT_LABEL, fmtAgo, fmtDateTime, fmtDuration, RUN_STATUS, type Page, type Run } from "./lib";
import { LoadError, Notice, Skeleton, Tag, useAgent, useLoad, type Filter } from "./parts";

function summary(r: Run) {
  const o = r.output ?? {};
  if (r.error?.message) {
    if (/overloaded|unavailable/i.test(r.error.message) || r.error.code === "GEMINI_OVERLOADED") return "The AI model was busy";
    if (/quota|rate/i.test(r.error.message) || /QUOTA|RATE/.test(r.error.code ?? "")) return "The AI quota ran out for now";
    return r.error.message;
  }
  if (o.totals) return `${o.totals.leads_created ?? 0} new leads`;
  if (o.total_score !== undefined) return `Score ${o.total_score}`;
  if (o.draft_id) return "Draft written";
  if (o.steps) return `${o.steps.length} analysis steps`;
  if (o.status === "no_website") return "No website to audit";
  return "";
}

export default function Activity({ id, filter }: { id: string | null; filter: Filter }) {
  const { open } = useAgent();
  const [agent, setAgent] = useState(filter.agent ?? "");
  const [status, setStatus] = useState(filter.status ?? "");
  const list = useLoad(() => agentApi<Page<Run>>("agents/runs", { query: { agent, status, limit: 50 } }), [agent, status], (r) => r.data.some((x) => x.status === "running"));
  const rows = list.data?.data ?? [];

  return (
    <div className={a.split}>
      <section className={a.listCol} aria-label="Agent runs">
        <div className={a.filters}>
          <select className={a.select} aria-label="Agent" value={agent} onChange={(e) => setAgent(e.target.value)}>
            <option value="">Every agent</option>
            {Object.entries(AGENT_LABEL).map(([v, label]) => <option key={v} value={v}>{label}</option>)}
          </select>
          <select className={a.select} aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">Any status</option>
            {Object.entries(RUN_STATUS).map(([v, [label]]) => <option key={v} value={v}>{label}</option>)}
          </select>
        </div>
        <span className={a.small}>Technical record of every run: input, result, errors, AI tokens and time.</span>
        {list.error ? <LoadError error={list.error} retry={list.reload} /> : !list.data ? <Skeleton /> : rows.length === 0 ? (
          <Empty title="No runs" body="Searches, analyses and drafts are logged here." />
        ) : (
          <div className={d.list}>
            {rows.map((r) => (
              <button key={r.id} type="button" className={d.listRow} aria-current={r.id === id} onClick={() => open("activity", r.id, { agent, status })} style={{ gridTemplateColumns: "minmax(0, 1fr) auto" }}>
                <span className={a.rowTitle}>{AGENT_LABEL[r.agent_name] ?? r.agent_name}</span>
                <Tag map={RUN_STATUS} value={r.status} />
                <span className={a.rowMeta}>{fmtAgo(r.started_at)} · {fmtDuration(r.duration_ms)}{summary(r) ? ` · ${summary(r)}` : ""}</span>
              </button>
            ))}
          </div>
        )}
      </section>
      <section className={a.detailCol} aria-label="Run">
        {id ? <RunView key={id} id={id} /> : <Empty title="Pick a run" body="Open a failed run to see why it failed." />}
      </section>
    </div>
  );
}

function RunView({ id }: { id: string }) {
  const { open } = useAgent();
  const run = useLoad(() => agentApi<{ data: Run }>(`agents/runs/${id}`).then((r) => r.data), [id], (r) => r.status === "running");
  if (run.error) return <LoadError error={run.error} retry={run.reload} title="Could not load this run" />;
  if (!run.data) return <Skeleton />;
  const r = run.data;
  const parent = typeof r.input?.parent_run_id === "string" ? r.input.parent_run_id : null;
  return (
    <>
      <div className={a.stack}>
        <h2 className={a.title}>{AGENT_LABEL[r.agent_name] ?? r.agent_name}</h2>
        <div className={a.meta}><Tag map={RUN_STATUS} value={r.status} /><span>{fmtDateTime(r.started_at)}</span></div>
      </div>
      {r.error && <Notice tone="bad"><strong>{r.error.code}</strong><span>{r.error.message}</span></Notice>}
      <dl className={a.dl}>
        <dt>Duration</dt><dd>{fmtDuration(r.duration_ms)}</dd>
        <dt>Finished</dt><dd>{fmtDateTime(r.finished_at)}</dd>
        <dt>Model</dt><dd>{r.model ?? "—"}</dd>
        <dt>AI tokens</dt><dd>{r.input_tokens !== null && r.input_tokens !== undefined ? `${r.input_tokens.toLocaleString("en-GB")} in · ${(r.output_tokens ?? 0).toLocaleString("en-GB")} out` : "—"}</dd>
        {r.lead_id && <><dt>Lead</dt><dd><button type="button" className={a.linkBtn} onClick={() => open("leads", r.lead_id)}>Open lead</button></dd></>}
        {r.campaign_id && <><dt>Campaign</dt><dd><button type="button" className={a.linkBtn} onClick={() => open("campaigns", r.campaign_id)}>Open campaign</button></dd></>}
        {parent && <><dt>Part of</dt><dd><button type="button" className={a.linkBtn} onClick={() => open("activity", parent)}>Parent run</button></dd></>}
      </dl>
      <section className={a.block}><h3 className={a.h2}>Input</h3><pre className={a.pre}>{JSON.stringify(r.input ?? {}, null, 2)}</pre></section>
      <section className={a.block}><h3 className={a.h2}>Output</h3><pre className={a.pre}>{JSON.stringify(r.output ?? {}, null, 2)}</pre></section>
    </>
  );
}
