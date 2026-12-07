"use client";
import { useEffect, useRef, useState } from "react";
import d from "../dash.module.css";
import { Empty } from "../ui";
import a from "./agent.module.css";
import {
  AgentError, agentApi, AGENT_LABEL, author, BASIS, CHANNEL, country, COUNTRIES, CRITERIA, DRAFT_STATUS, EVENT, fmtAgo, fmtDateTime, fmtDuration,
  LEAD_STATUS, method, PRIORITY, RUN_STATUS, SERVICE, SEVERITY, SOURCE_TYPE, SUPPRESSION, WEBSITE_STATUS,
  type Analysis, type Audit, type Draft, type Lead, type LeadDetail, type Page, type Run, type Score,
} from "./lib";
import { ErrorLine, LoadError, Meter, Notice, Out, ScoreLine, Skeleton, Steps, Tag, useAction, useAgent, useLoad, useReviewer, type Filter } from "./parts";

const PAGE = 25;

export default function Leads({ id, filter }: { id: string | null; filter: Filter }) {
  const { open } = useAgent();
  const [q, setQ] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState(filter.status ?? "");
  const [ctry, setCtry] = useState("");
  const [sort, setSort] = useState(filter.sort ?? "discovered_at");
  const [limit, setLimit] = useState(PAGE);
  const campaign = filter.campaign_id;

  useEffect(() => {
    const t = setTimeout(() => { setSearch(q.trim()); setLimit(PAGE); }, 300);
    return () => clearTimeout(t);
  }, [q]);
  const pick = (set: (v: string) => void) => (e: React.ChangeEvent<HTMLSelectElement>) => { set(e.target.value); setLimit(PAGE); };

  const list = useLoad(
    () => agentApi<Page<Lead>>("leads", { query: { q: search, status, country: ctry, sort, order: sort === "name" ? "asc" : "desc", limit, campaign_id: campaign } }),
    [search, status, ctry, sort, limit, campaign],
  );
  const rows = list.data?.data ?? [];
  const total = list.data?.pagination.total ?? 0;

  return (
    <div className={a.split}>
      <section className={a.listCol} aria-label="Leads">
        <input className={d.input} type="search" placeholder="Search business name" aria-label="Search leads" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className={a.filters}>
          <select className={a.select} aria-label="Status" value={status} onChange={pick(setStatus)}>
            <option value="">Any status</option>
            {Object.entries(LEAD_STATUS).map(([v, [label]]) => <option key={v} value={v}>{label}</option>)}
          </select>
          <select className={a.select} aria-label="Country" value={ctry} onChange={pick(setCtry)}>
            <option value="">Any country</option>
            {COUNTRIES.map(([c, name]) => <option key={c} value={c}>{name}</option>)}
          </select>
          <select className={a.select} aria-label="Sort" value={sort} onChange={pick(setSort)} style={{ gridColumn: "1 / -1" }}>
            <option value="discovered_at">Newest first</option>
            <option value="score">Highest score</option>
            <option value="name">Name A–Z</option>
          </select>
        </div>
        {campaign && <p className={a.small}>Showing one campaign&apos;s leads. <button type="button" className={a.linkBtn} onClick={() => open("leads")}>Show all</button></p>}
        <span className={a.small} aria-live="polite">{list.loading && !list.data ? "Loading…" : `${total} lead${total === 1 ? "" : "s"}`}</span>
        {list.error ? <LoadError error={list.error} retry={list.reload} /> : !list.data ? <Skeleton /> : rows.length === 0 ? (
          <Empty title="No leads here" body={status || ctry || search ? "Nothing matches these filters." : "Run a search from an active campaign to find businesses."} />
        ) : (
          <div className={d.list}>
            {rows.map((l) => (
              <button key={l.id} type="button" className={d.listRow} aria-current={l.id === id} onClick={() => open("leads", l.id, filter)} style={{ gridTemplateColumns: "minmax(0, 1fr) 112px" }}>
                <span className={a.rowTitle}>{l.business_name}</span>
                <ScoreLine value={l.latest_score} />
                <span className={a.rowMeta}>
                  <Tag map={LEAD_STATUS} value={l.status} />
                  {[l.industry, l.city, country(l.country_code)].filter(Boolean).join(" · ")}
                </span>
              </button>
            ))}
          </div>
        )}
        {rows.length < total && limit < 100 && (
          <button type="button" className={`btn btn-outline btn-sm ${a.more}`} disabled={list.loading} onClick={() => setLimit((n) => Math.min(100, n + PAGE))}>Show more</button>
        )}
        {rows.length < total && limit >= 100 && <p className={a.small}>Showing the first 100. Narrow the filters to see the rest.</p>}
      </section>
      <section className={a.detailCol} aria-label="Lead">
        {id ? <LeadView key={id} id={id} reloadList={list.reload} /> : <Empty title="Pick a lead" body="Its research, score, website audit and messages show here." />}
      </section>
    </div>
  );
}

const PROGRESS = ["Found", "Analyzed", "Qualified", "Message approved", "Contacted", "Replied", "Meeting"];

function progress(lead: LeadDetail, drafts: Draft[]) {
  if (lead.status === "meeting" || lead.status === "won") return PROGRESS.length;
  if (lead.status === "replied") return 6;
  if (lead.status === "contacted") return 5;
  if (drafts.some((x) => ["approved", "sending", "sent", "failed"].includes(x.status))) return 4;
  if (lead.status === "qualified") return 3;
  return lead.latest_analysis ? 2 : 1;
}

function LeadView({ id, reloadList }: { id: string; reloadList: () => void }) {
  const { open, refreshCounts } = useAgent();
  const lead = useLoad(() => agentApi<{ data: LeadDetail }>(`leads/${id}`).then((r) => r.data), [id]);
  const runs = useLoad(() => agentApi<Page<Run>>("agents/runs", { query: { lead_id: id, limit: 8 } }), [id], (r) => r.data.some((x) => x.status === "running"));
  const act = useAction();
  const running = runs.polling;

  // when a run finishes, refresh the lead it changed
  const wasRunning = useRef(false);
  useEffect(() => {
    if (wasRunning.current && !running) { lead.reload(); reloadList(); }
    wasRunning.current = running;
  }, [running]); // eslint-disable-line react-hooks/exhaustive-deps

  if (lead.error) return <LoadError error={lead.error} retry={lead.reload} title="Could not load this lead" />;
  if (!lead.data) return <Skeleton />;
  const l = lead.data;
  const analysis = l.latest_analysis;
  const drafts = l.outreach?.drafts ?? [];
  const suppressed = l.outreach?.suppressed;
  const pending = drafts.find((x) => x.status === "pending_approval");
  const approved = drafts.find((x) => ["approved", "failed"].includes(x.status));
  const channel = l.public_email || !l.public_phone ? "email" : "whatsapp";

  const analyze = (steps?: string[]) =>
    act.run("analyze", async () => { await agentApi(`leads/${id}/analyze`, { method: "POST", body: steps ? { steps } : {} }); await runs.reload(); });
  const generate = (ch: string) =>
    act.run("generate", async () => {
      try {
        const r = await agentApi<{ data: Draft }>(`leads/${id}/generate-outreach`, { method: "POST", body: { channel: ch } });
        refreshCounts();
        open("outreach", r.data.id);
      } catch (e) {
        if (e instanceof AgentError && e.code === "DRAFT_EXISTS" && typeof e.details.draft_id === "string") return open("outreach", e.details.draft_id);
        throw e;
      }
    });

  let next: { title: string; text: string; body?: React.ReactNode };
  if (suppressed) next = { title: "Do not contact this lead", text: `It is on the do-not-contact list (${SUPPRESSION[suppressed.reason] ?? suppressed.reason}). No message can be approved or sent.` };
  else if (running) next = { title: "Analysis is running", text: "Usually 10–60 seconds. This page updates by itself." };
  else if (l.status === "won") next = { title: "Won", text: "This lead became a client. Its history stays below." };
  else if (l.status === "lost" || l.status === "archived") next = { title: "Not pursued", text: "This lead was marked lost or archived." };
  else if (["contacted", "replied", "meeting"].includes(l.status)) next = { title: l.status === "contacted" ? "Wait for a reply" : l.status === "replied" ? "Book a meeting" : "Follow up after the meeting", text: "Record replies, meetings and opt-outs under Messages so the team knows where this stands." };
  else if (approved) next = { title: "Send the approved message", text: "It is approved and waiting to be sent.", body: <button type="button" className="btn btn-primary btn-sm" onClick={() => open("outreach", approved.id)}>Open message</button> };
  else if (pending) next = { title: "Review the draft", text: "A draft is waiting for your approval.", body: <button type="button" className="btn btn-primary btn-sm" onClick={() => open("outreach", pending.id)}>Open draft</button> };
  else if (!analysis) next = { title: "Analyze this lead", text: "The agent checks the website, researches public sources and scores the lead from 0 to 100.", body: <button type="button" className="btn btn-primary btn-sm" disabled={!!act.busy} onClick={() => analyze()}>{act.busy === "analyze" ? "Starting…" : "Analyze lead"}</button> };
  else if (!analysis.opportunities?.length) next = { title: "No evidence-backed opportunity", text: "Messages are only written from opportunities with evidence. Re-analyze later or skip this lead." };
  else {
    const qualified = l.status === "qualified";
    const min = l.latest_score?.reasoning?.min_score;
    next = {
      title: qualified ? "Write a draft" : "Score is below the campaign minimum",
      text: qualified ? "The draft is written from the opportunities found, then you review it before anything is sent." : `Score ${l.latest_score?.total_score ?? "—"}${min !== undefined ? ` is under ${min}` : ""}. Usually skipped, but you can still write a draft.`,
      body: <GenerateButtons busy={act.busy} channel={channel} primary={qualified} onGenerate={generate} />,
    };
  }

  return (
    <>
      <div className={a.stack}>
        <h2 className={a.title}>{l.business_name}</h2>
        <div className={a.meta}>
          <Tag map={LEAD_STATUS} value={l.status} />
          {l.priority && <Tag tone={PRIORITY[l.priority]?.[1]}>{PRIORITY[l.priority]?.[0]} priority</Tag>}
          <span>{[l.industry, l.city, country(l.country_code)].filter(Boolean).join(" · ")}</span>
          {l.website_url ? <Out href={l.website_url} /> : <span className={a.small}>{analysis?.digital_presence?.website_status === "none" ? "No website found" : "No website on record"}</span>}
          {l.campaign_id && <button type="button" className={a.linkBtn} onClick={() => open("campaigns", l.campaign_id)}>Campaign</button>}
        </div>
        {(l.address || l.public_phone || l.public_email) && <p className={a.small}>{[l.address, l.public_phone, l.public_email].filter(Boolean).join(" · ")}</p>}
      </div>

      <Steps labels={PROGRESS} current={progress(l, drafts)} />

      <div className={a.next}>
        <span className={a.nextLabel}>Next step</span>
        <p className={a.h2}>{next.title}</p>
        <p className={d.muted}>{next.text}</p>
        {next.body}
        <ErrorLine error={act.error} />
        {analysis && !running && !suppressed && (
          <details className={a.details}>
            <summary>Analyze again</summary>
            <div className={a.inline}>
              <button type="button" className="btn btn-outline btn-sm" disabled={!!act.busy} onClick={() => analyze()}>Full analysis</button>
              <button type="button" className="btn btn-outline btn-sm" disabled={!!act.busy} onClick={() => analyze(["business_research", "lead_scoring"])}>Research and score only</button>
            </div>
          </details>
        )}
      </div>

      <ScoreBlock score={l.latest_score} />
      <SummaryBlock analysis={analysis} />

      <section className={a.block} aria-labelledby="msg-title">
        <div className={a.blockHead}>
          <h3 id="msg-title" className={a.h2}>Messages</h3>
          <span className={a.small}>Every message needs a person&apos;s approval before it is sent.</span>
        </div>
        {suppressed && <Notice tone="bad"><strong>Do not contact.</strong> On the do-not-contact list ({SUPPRESSION[suppressed.reason] ?? suppressed.reason}){suppressed.since ? ` since ${fmtDateTime(suppressed.since)}` : ""}.</Notice>}
        {drafts.length ? (
          <ul className={a.items}>
            {drafts.map((x) => (
              <li key={x.id}>
                <span className={a.inline}>
                  <button type="button" className={a.linkBtn} onClick={() => open("outreach", x.id)}>{x.subject ?? `${CHANNEL[x.channel] ?? x.channel} message`}</button>
                  <Tag map={DRAFT_STATUS} value={x.status} />
                </span>
                <span className={a.small}>{CHANNEL[x.channel] ?? x.channel} · {author(x.generated_by_model)} · {fmtAgo(x.created_at)}{x.reviewed_by ? ` · reviewed by ${x.reviewed_by}` : ""}</span>
              </li>
            ))}
          </ul>
        ) : <p className={a.small}>No drafts yet.</p>}
        {!suppressed && analysis?.opportunities?.length && (pending || approved) ? (
          <details className={a.details}>
            <summary>Write another draft (e.g. on a different channel)</summary>
            <GenerateButtons busy={act.busy} channel={channel === "email" ? "whatsapp" : "email"} primary={false} onGenerate={generate} />
          </details>
        ) : null}
        <h4 className={a.h3}>Communication history</h4>
        {l.outreach?.logs?.length ? (
          <ul className={a.items}>
            {l.outreach.logs.map((log) => (
              <li key={log.id}>
                <strong>{EVENT[log.event_type] ?? log.event_type}</strong>
                <span className={a.small}>{fmtDateTime(log.occurred_at)} · {CHANNEL[log.channel] ?? log.channel}{log.details?.recorded_by || log.details?.sent_by ? ` · by ${log.details.recorded_by ?? log.details.sent_by}` : ""}</span>
                {(log.details?.notes || log.details?.note) && <span className={d.muted}>{log.details.notes ?? log.details.note}</span>}
              </li>
            ))}
          </ul>
        ) : <p className={a.small}>Nothing recorded yet.</p>}
        <details className={a.details} open={["contacted", "replied", "meeting"].includes(l.status)}>
          <summary>Record a reply, meeting or opt-out</summary>
          <CommunicationForm leadId={id} onDone={() => { lead.reload(); reloadList(); }} />
        </details>
      </section>

      <ResearchBlock analysis={analysis} />
      <AuditBlock audit={l.latest_website_audit} hasWebsite={!!l.website_url} />

      <section className={a.block} aria-labelledby="src-title">
        <h3 id="src-title" className={a.h2}>Sources</h3>
        {l.sources?.length ? (
          <ul className={a.items}>
            {l.sources.map((s) => (
              <li key={s.id}>
                <Out href={s.source_url}>{s.raw_data?.title || s.source_url}</Out>
                {s.raw_data?.snippet && <span className={d.muted}>{s.raw_data.snippet}</span>}
                <span className={a.small}>{SOURCE_TYPE[s.source_type] ?? s.source_type}{s.raw_data?.query ? ` · query “${s.raw_data.query}”` : ""} · {fmtDateTime(s.retrieved_at)}</span>
                {(s.source_type === "geoapify" || s.source_type === "openstreetmap") && (
                  <span className={a.attribution}>
                    Data © <Out href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</Out> (ODbL)
                    {s.source_type === "geoapify" && <> · Powered by <Out href="https://www.geoapify.com/">Geoapify</Out></>}
                  </span>
                )}
              </li>
            ))}
          </ul>
        ) : <p className={a.small}>No sources recorded.</p>}
      </section>

      <section className={a.block} aria-labelledby="runs-title">
        <h3 id="runs-title" className={a.h2}>Agent activity</h3>
        {runs.data?.data.length ? (
          <ul className={a.items}>
            {runs.data.data.map((r) => (
              <li key={r.id}>
                <span className={a.inline}>
                  <button type="button" className={a.linkBtn} onClick={() => open("activity", r.id)}>{AGENT_LABEL[r.agent_name] ?? r.agent_name}</button>
                  <Tag map={RUN_STATUS} value={r.status} />
                </span>
                <span className={a.small}>{fmtAgo(r.started_at)} · {fmtDuration(r.duration_ms)}{r.error?.message ? ` · ${r.error.message}` : ""}</span>
              </li>
            ))}
          </ul>
        ) : <p className={a.small}>No activity yet.</p>}
      </section>
    </>
  );
}

function GenerateButtons({ busy, channel, primary, onGenerate }: { busy: string | null; channel: string; primary: boolean; onGenerate: (ch: string) => void }) {
  const [ch, setCh] = useState(channel);
  return (
    <div className={a.inline}>
      <select className={a.select} style={{ width: "auto" }} aria-label="Channel" value={ch} onChange={(e) => setCh(e.target.value)}>
        <option value="email">Email</option>
        <option value="whatsapp">WhatsApp</option>
      </select>
      <button type="button" className={`btn btn-sm ${primary ? "btn-primary" : "btn-outline"}`} disabled={!!busy} onClick={() => onGenerate(ch)}>
        {busy === "generate" ? "Writing… (up to a minute)" : "Write draft"}
      </button>
    </div>
  );
}

function ScoreBlock({ score }: { score: Score | null }) {
  return (
    <section className={a.block} aria-labelledby="score-title">
      <div className={a.blockHead}>
        <h3 id="score-title" className={a.h2}>Lead score</h3>
        {score && <span className={a.small}>{fmtAgo(score.created_at)} · {method(score.model)}</span>}
      </div>
      {!score ? <p className={a.small}>Not scored yet.</p> : (
        <>
          <p className={a.kpiNumber}>{score.total_score}<span className={d.faint} style={{ fontWeight: 400 }}>/ 100</span><Tag tone={PRIORITY[score.priority]?.[1]}>{PRIORITY[score.priority]?.[0] ?? score.priority}</Tag></p>
          <p className={a.small}>{score.reasoning?.qualified ? "Meets" : "Below"} the campaign minimum ({score.reasoning?.min_score ?? "—"}). An estimate of the sales opportunity, not a promise to buy.</p>
          <ul className={a.items}>
            {Object.keys(CRITERIA).filter((k) => score.reasoning?.criteria?.[k]).map((k) => {
              const c = score.reasoning!.criteria![k];
              return (
                <li key={k}>
                  <span className={a.inline} style={{ justifyContent: "space-between" }}><span>{CRITERIA[k]}</span><span className={a.scoreNum}>{c.points}/{c.max}</span></span>
                  <Meter value={c.points} max={c.max} label={`${CRITERIA[k]}: ${c.points} of ${c.max}`} />
                  <span className={d.muted}>{c.explanation}</span>
                  <span className={a.inline}>
                    <Tag tone="muted">{BASIS[c.basis] ?? c.basis}</Tag>
                    {(c.evidence ?? []).length ? c.evidence!.map((e) => <span key={e} className={a.ref}>{e}</span>) : <span className={a.small}>no evidence</span>}
                  </span>
                </li>
              );
            })}
          </ul>
          {score.reasoning?.notes && <p className={a.small}>Note: {score.reasoning.notes}</p>}
        </>
      )}
    </section>
  );
}

function SummaryBlock({ analysis }: { analysis: Analysis | null }) {
  return (
    <section className={a.block} aria-labelledby="sum-title">
      <div className={a.blockHead}>
        <h3 id="sum-title" className={a.h2}>Summary and recommendation</h3>
        {analysis && <span className={a.small}>Researched {fmtAgo(analysis.created_at)} · {method(analysis.model)}{analysis.confidence ? ` · ${analysis.confidence} confidence` : ""}</span>}
      </div>
      {!analysis ? <p className={a.small}>Not analyzed yet.</p> : (
        <>
          <p className={a.prose}>{analysis.summary ?? "No summary."}</p>
          <dl className={a.dl}>
            <dt>Business type</dt><dd>{analysis.business_type ?? "—"}</dd>
            <dt>Website</dt><dd>{WEBSITE_STATUS[analysis.digital_presence?.website_status ?? ""] ?? "—"}{analysis.digital_presence?.website_notes ? <span className={d.muted}> — {analysis.digital_presence.website_notes}</span> : null}</dd>
            <dt>NATY services</dt>
            <dd className={a.inline}>{analysis.recommended_services?.length ? analysis.recommended_services.map((s) => <Tag key={s} tone="accent">{SERVICE[s] ?? s}</Tag>) : "No recommendation backed by evidence"}</dd>
          </dl>
          {analysis.opportunities?.length ? (
            <ul className={a.items}>
              {analysis.opportunities.map((o, i) => (
                <li key={i}>
                  <span className={a.inline}><strong>{o.title}</strong><Tag tone={PRIORITY[o.priority]?.[1]}>{PRIORITY[o.priority]?.[0] ?? o.priority}</Tag></span>
                  <span>{o.description}</span>
                  <span className={a.inline}>
                    <span className={a.small}>{SERVICE[o.naty_service] ?? o.naty_service} · evidence</span>
                    {(o.evidence_refs ?? []).map((e) => <span key={e} className={a.ref}>{e}</span>)}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
        </>
      )}
    </section>
  );
}

function ResearchBlock({ analysis }: { analysis: Analysis | null }) {
  if (!analysis) return null;
  const links = [...(analysis.digital_presence?.social_profiles ?? []).map((x) => ({ url: x.url, label: x.network })), ...(analysis.digital_presence?.other_listings ?? []).map((x) => ({ url: x.url, label: x.platform }))];
  return (
    <section className={a.block} aria-labelledby="res-title">
      <div className={a.blockHead}>
        <h3 id="res-title" className={a.h2}>Research</h3>
        <span className={a.small}>Facts always have a source. Assumptions are kept apart and never count as evidence.</span>
      </div>
      <h4 className={a.h3}>Verified facts</h4>
      {analysis.verified_facts?.length ? (
        <ul className={a.items}>
          {analysis.verified_facts.map((f, i) => (
            <li key={i}>
              <span>{f.fact}</span>
              <span className={a.inline}><span className={a.ref}>V{i + 1}</span><span className={a.ref}>{f.source_ref}</span>{f.source_url && <Out href={f.source_url} />}</span>
            </li>
          ))}
        </ul>
      ) : <p className={a.small}>No fact passed the source check.</p>}
      <h4 className={a.h3}>Assumptions</h4>
      {analysis.assumptions?.length ? (
        <ul className={a.items}>
          {analysis.assumptions.map((x, i) => (
            <li key={i}><span>{x.assumption}</span><span className={a.small}><span className={a.ref}>A{i + 1}</span> {x.confidence} confidence · basis: {x.basis}</span></li>
          ))}
        </ul>
      ) : <p className={a.small}>None.</p>}
      {analysis.data_gaps?.length ? (
        <>
          <h4 className={a.h3}>Still unknown</h4>
          <ul className={a.items}>{analysis.data_gaps.map((g, i) => <li key={i} className={d.muted}>{g}</li>)}</ul>
        </>
      ) : null}
      {links.length ? (
        <>
          <h4 className={a.h3}>Elsewhere online</h4>
          <div className={a.inline}>{links.map((x) => <Out key={x.url} href={x.url}>{x.label ? `${x.label} · ` : ""}{x.url}</Out>)}</div>
        </>
      ) : null}
    </section>
  );
}

function AuditBlock({ audit, hasWebsite }: { audit: Audit | null; hasWebsite: boolean }) {
  return (
    <section className={a.block} aria-labelledby="audit-title">
      <div className={a.blockHead}>
        <h3 id="audit-title" className={a.h2}>Website audit</h3>
        {audit && <span className={a.small}>Audited {fmtAgo(audit.audited_at)}</span>}
      </div>
      {!audit ? <p className={a.small}>{hasWebsite ? "Not audited yet." : "No known website to audit."}</p> : (
        <>
          <dl className={a.dl}>
            <dt>URL</dt><dd><Out href={audit.final_url ?? audit.url}>{audit.final_url ?? audit.url}</Out></dd>
            <dt>Reachable</dt><dd>{audit.is_reachable === null ? "Not checked (robots.txt)" : audit.is_reachable ? `Yes · HTTP ${audit.http_status}` : `No (${audit.error ?? "failed"})`}</dd>
            <dt>HTTPS</dt><dd>{audit.uses_https === null ? "—" : audit.uses_https ? "Yes" : "No"}</dd>
            <dt>First response</dt><dd>{audit.response_time_ms !== null ? `${audit.response_time_ms} ms` : "—"}</dd>
            {audit.raw_result?.signals && <><dt>Page title</dt><dd>{audit.raw_result.signals.title ?? "—"}</dd><dt>Platform</dt><dd>{audit.raw_result.signals.platform ?? "Not detected"}</dd></>}
            <dt>PageSpeed (mobile)</dt><dd>{audit.performance_score !== null ? `Performance ${audit.performance_score} · SEO ${audit.seo_score ?? "—"} · Accessibility ${audit.accessibility_score ?? "—"}` : "Not available"}</dd>
          </dl>
          <h4 className={a.h3}>Findings</h4>
          {audit.findings?.length ? (
            <ul className={a.items}>
              {audit.findings.map((f, i) => (
                <li key={`${f.id}-${i}`}>
                  <span className={a.inline}><Tag tone={SEVERITY[f.severity]?.[1]}>{SEVERITY[f.severity]?.[0] ?? f.severity}</Tag><strong>{f.title}</strong></span>
                  <span className={a.small}><span className={a.ref}>F{i + 1}</span> {f.evidence}</span>
                </li>
              ))}
            </ul>
          ) : <p className={a.small}>No findings.</p>}
        </>
      )}
    </section>
  );
}

const EVENTS: [string, string][] = [["replied", "They replied"], ["meeting_booked", "Meeting booked"], ["opt_out", "Asked not to be contacted"], ["bounced", "E-mail bounced"], ["note", "Note"]];

function CommunicationForm({ leadId, onDone }: { leadId: string; onDone: () => void }) {
  const [event, setEvent] = useState("replied");
  const [channel, setChannel] = useState("email");
  const [notes, setNotes] = useState("");
  const [done, setDone] = useState("");
  const reviewer = useReviewer();
  const act = useAction();
  return (
    <form
      className={a.form}
      onSubmit={(e) => {
        e.preventDefault();
        setDone("");
        reviewer.remember();
        act.run("record", async () => {
          await agentApi(`leads/${leadId}/communication`, { method: "POST", body: { event_type: event, channel, recorded_by: reviewer.name.trim(), ...(notes.trim() ? { notes: notes.trim() } : {}) } });
          setNotes("");
          setDone(event === "opt_out" ? "Opt-out recorded. This lead will not be contacted again." : "Recorded.");
          onDone();
        });
      }}
    >
      <div className={d.row}>
        <label className={d.field}><span className={d.label}>What happened</span>
          <select className={a.select} value={event} onChange={(e) => setEvent(e.target.value)}>{EVENTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        </label>
        <label className={d.field}><span className={d.label}>Channel</span>
          <select className={a.select} value={channel} onChange={(e) => setChannel(e.target.value)}>{Object.entries(CHANNEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        </label>
      </div>
      <label className={d.field}><span className={d.label}>Notes (optional)</span>
        <textarea className={d.textarea} maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. asked for a quote for a company profile site" />
      </label>
      <label className={d.field}><span className={d.label}>Your name</span>
        <input className={d.input} required maxLength={120} value={reviewer.name} onChange={(e) => reviewer.setName(e.target.value)} />
      </label>
      {event === "opt_out" && <Notice tone="warn">This adds the lead to the do-not-contact list. It cannot be messaged again from the agent.</Notice>}
      <ErrorLine error={act.error} />
      {done && <p className={d.muted} role="status">{done}</p>}
      <div><button className="btn btn-outline btn-sm" disabled={!!act.busy}>{act.busy ? "Saving…" : "Record"}</button></div>
    </form>
  );
}
