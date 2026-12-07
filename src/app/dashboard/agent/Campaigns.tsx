"use client";
import { useMemo, useState } from "react";
import d from "../dash.module.css";
import { Chips, Empty, useConfirm } from "../ui";
import a from "./agent.module.css";
import { AgentError, agentApi, CAMPAIGN_STATUS, country, COUNTRIES, fmtAgo, fmtDateTime, fmtDuration, RUN_STATUS, type Campaign, type Industries, type Lead, type Page, type Run } from "./lib";
import { ErrorLine, LoadError, Meter, Notice, Skeleton, Steps, Tag, useAction, useAgent, useLoad, type Filter } from "./parts";

export default function Campaigns({ id, filter }: { id: string | null; filter: Filter }) {
  const { open } = useAgent();
  const [creating, setCreating] = useState(filter.new === "1" && !id);
  const list = useLoad(() => agentApi<Page<Campaign>>("campaigns", { query: { limit: 100 } }), []);
  const rows = list.data?.data ?? [];

  return (
    <div className={a.split}>
      <section className={a.listCol} aria-label="Campaigns">
        <button type="button" className="btn btn-primary btn-sm" onClick={() => { setCreating(true); open("campaigns"); }}>New campaign</button>
        {list.error ? <LoadError error={list.error} retry={list.reload} /> : !list.data ? <Skeleton /> : rows.length === 0 ? (
          <Empty title="No campaigns yet" body="A campaign says where to look: a country, cities and industries." />
        ) : (
          <div className={d.list}>
            {rows.map((c) => (
              <button key={c.id} type="button" className={d.listRow} aria-current={!creating && c.id === id} onClick={() => { setCreating(false); open("campaigns", c.id); }} style={{ gridTemplateColumns: "minmax(0, 1fr) auto" }}>
                <span className={a.rowTitle}>{c.name}</span>
                <Tag map={CAMPAIGN_STATUS} value={c.status} />
                <span className={a.rowMeta}>{[country(c.target_country_code), c.target_cities.slice(0, 2).join(", "), c.target_industries.slice(0, 3).join(", ")].filter(Boolean).join(" · ")}</span>
              </button>
            ))}
          </div>
        )}
      </section>
      <section className={a.detailCol} aria-label="Campaign">
        {creating ? (
          <>
            <h2 className={a.title}>New campaign</h2>
            <CampaignForm onSaved={(c) => { setCreating(false); list.reload(); open("campaigns", c.id); }} onCancel={() => setCreating(false)} />
          </>
        ) : id ? <CampaignView key={id} id={id} reloadList={list.reload} /> : (
          <Empty title="Pick a campaign" body="Its targets, lead search and search history show here." />
        )}
      </section>
    </div>
  );
}

const ACTIONS: [string, string, string[]][] = [
  ["activate", "Activate", ["draft"]], ["pause", "Pause", ["active"]], ["resume", "Resume", ["paused"]],
  ["complete", "Mark complete", ["active", "paused"]], ["archive", "Archive", ["draft", "active", "paused", "completed"]],
];

// "places: Cafe @ Bandung #2" is the agent's key for one page of map results.
function describeQuery(q: string) {
  const m = /^places: (.+) @ (.+) #(\d+)$/.exec(q);
  return m ? { source: "Map", text: `${m[1]} in ${m[2]}${m[3] !== "1" ? ` (page ${m[3]})` : ""}` } : { source: "Web", text: q };
}

function CampaignView({ id, reloadList }: { id: string; reloadList: () => void }) {
  const { open } = useAgent();
  const [editing, setEditing] = useState(false);
  const [queries, setQueries] = useState(3);
  const [message, setMessage] = useState("");
  const { ask, dialog } = useConfirm();
  const act = useAction();
  const campaign = useLoad(() => agentApi<{ data: Campaign }>(`campaigns/${id}`).then((r) => r.data), [id]);
  const counts = useLoad(async () => {
    const total = (status?: string) => agentApi<Page<Lead>>("leads", { query: { campaign_id: id, status, limit: 1 } }).then((r) => r.pagination.total);
    const [all, fresh, qualified] = await Promise.all([total(), total("new"), total("qualified")]);
    return { all, fresh, qualified };
  }, [id]);
  const runs = useLoad(() => agentApi<Page<Run>>("agents/runs", { query: { campaign_id: id, agent: "lead_finder", limit: 10 } }), [id], (r) => r.data.some((x) => x.status === "running"));

  if (campaign.error) return <LoadError error={campaign.error} retry={campaign.reload} title="Could not load this campaign" />;
  if (!campaign.data) return <Skeleton />;
  const c = campaign.data;
  const n = counts.data ?? { all: 0, fresh: 0, qualified: 0 };
  const running = runs.polling;

  let blocked = "";
  if (c.status === "draft") blocked = "This campaign is a draft. Activate it to search for leads.";
  else if (c.status === "paused") blocked = "This campaign is paused. Resume it to search again.";
  else if (c.status !== "active") blocked = "This campaign is completed or archived, so it no longer searches.";
  else if (!c.target_industries.length) blocked = "Add at least one industry to the targets.";
  else if (n.all >= c.lead_limit) blocked = `The limit of ${c.lead_limit} leads is reached. Raise it in the targets to search again.`;
  else if (running) blocked = "A search is running. This page updates by itself.";
  const step = c.status === "draft" ? 1 : !["active", "paused"].includes(c.status) ? 4 : n.all === 0 ? 2 : 3;

  const transition = (action: string, label: string) =>
    act.run(action, async () => {
      if (action === "archive" && !(await ask({ title: `Archive ${c.name}?`, body: "It stops searching and can no longer be edited. Its leads stay.", yes: "Archive campaign", danger: true }))) return;
      if (action === "complete" && !(await ask({ title: `Mark ${c.name} complete?`, body: "It stops searching for new leads. Its leads stay.", yes: label, danger: false }))) return;
      await agentApi(`campaigns/${id}/${action}`, { method: "POST" });
      await campaign.reload(); reloadList();
    });
  const discover = () =>
    act.run("discover", async () => {
      setMessage("");
      const r = await agentApi<{ data: Run }>("agents/discover", { method: "POST", body: { campaign_id: id, max_queries: queries } });
      setMessage(`Search started in the background (${r.data.input?.queries?.length ?? queries} queries).`);
      await runs.reload();
    });

  if (editing) {
    return (
      <>
        <h2 className={a.title}>Edit targets</h2>
        <CampaignForm campaign={c} onSaved={() => { setEditing(false); campaign.reload(); reloadList(); }} onCancel={() => setEditing(false)} />
      </>
    );
  }

  return (
    <>
      <div className={a.stack}>
        <h2 className={a.title}>{c.name}</h2>
        <div className={a.meta}>
          <Tag map={CAMPAIGN_STATUS} value={c.status} />
          <span>{country(c.target_country_code)} · {c.target_cities.join(", ") || "all cities"} · messages in {c.preferred_language === "en" ? "English" : "Indonesian"}</span>
        </div>
        {c.description && <p className={d.muted}>{c.description}</p>}
      </div>

      <Steps labels={["Set targets", "Activate", "Find leads", "Analyze leads"]} current={step} />

      <div className={a.next}>
        <div className={a.blockHead}>
          <span className={a.nextLabel}>Lead search</span>
          <button type="button" className={a.linkBtn} onClick={() => open("leads", null, { campaign_id: id })}>See {n.all} lead{n.all === 1 ? "" : "s"}</button>
        </div>
        <div className={a.inline} style={{ justifyContent: "space-between" }}>
          <span><strong>{n.all}</strong> of {c.lead_limit} leads</span>
          <span className={a.small}>{n.qualified} qualified · minimum score {c.min_score}</span>
        </div>
        <Meter value={n.all} max={c.lead_limit} label={`${n.all} of ${c.lead_limit} leads`} />
        {blocked ? <p className={d.muted}>{blocked}</p> : (
          <div className={a.inline}>
            <label className={a.inline}>
              <span className={d.label}>Queries</span>
              <select className={a.select} style={{ width: "auto" }} value={queries} onChange={(e) => setQueries(Number(e.target.value))}>
                {[1, 2, 3, 5, 8, 10].map((q) => <option key={q} value={q}>{q}</option>)}
              </select>
            </label>
            <button type="button" className="btn btn-primary btn-sm" disabled={!!act.busy} onClick={discover}>{act.busy === "discover" ? "Starting…" : "Find leads"}</button>
          </div>
        )}
        <span className={a.small}>Each query uses map data (Geoapify, free daily credits) and web search (Tavily). Fewer queries spend less quota.</span>
        {message && <p className={d.muted} role="status">{message}</p>}
        {n.fresh > 0 && <Notice><span>{n.fresh} lead{n.fresh === 1 ? "" : "s"} from this campaign {n.fresh === 1 ? "is" : "are"} not analyzed yet. <button type="button" className={a.linkBtn} onClick={() => open("leads", null, { campaign_id: id, status: "new" })}>Open them</button> and analyze one by one.</span></Notice>}
        <ErrorLine error={act.error} />
      </div>

      <section className={a.block} aria-labelledby="status-title">
        <h3 id="status-title" className={a.h2}>Status</h3>
        <div className={a.inline}>
          {ACTIONS.filter(([, , from]) => from.includes(c.status)).map(([action, label]) => (
            <button key={action} type="button" className={`btn btn-sm ${action === "activate" || action === "resume" ? "btn-primary" : "btn-outline"}`} disabled={!!act.busy} onClick={() => transition(action, label)}>{label}</button>
          ))}
          {c.status !== "archived" && <button type="button" className={a.linkBtn} onClick={() => setEditing(true)}>Edit targets</button>}
        </div>
        <span className={a.small}>Created {fmtAgo(c.created_at)} · updated {fmtAgo(c.updated_at)}</span>
      </section>

      <section className={a.block} aria-labelledby="hist-title">
        <div className={a.blockHead}>
          <h3 id="hist-title" className={a.h2}>Search history</h3>
          <span className={a.small}>Map = Geoapify / OpenStreetMap · Web = Tavily</span>
        </div>
        {runs.data?.data.length ? (
          <ul className={a.items}>
            {runs.data.data.map((r) => (
              <li key={r.id}>
                <span className={a.inline} style={{ justifyContent: "space-between" }}>
                  <button type="button" className={a.linkBtn} onClick={() => open("activity", r.id)}>{fmtDateTime(r.started_at)}</button>
                  <Tag map={RUN_STATUS} value={r.status} />
                </span>
                <span className={a.small}>{r.output?.totals?.leads_created ?? "—"} new · {r.output?.totals?.duplicates ?? "—"} duplicates · {fmtDuration(r.duration_ms)}</span>
                {(r.input?.queries ?? []).map((q) => { const x = describeQuery(q); return <span key={q} className={a.small}><span className={a.ref}>{x.source}</span> {x.text}</span>; })}
              </li>
            ))}
          </ul>
        ) : <p className={a.small}>No searches yet. Activate the campaign, then Find leads.</p>}
      </section>
      {dialog}
    </>
  );
}

/** Chips whose typed text is lifted up, so the suggestions below can follow it. */
function IndustryInput({ value, onChange, text, setText }: { value: string[]; onChange: (v: string[]) => void; text: string; setText: (t: string) => void }) {
  const add = (raw: string) => {
    const items = raw.split(",").map((x) => x.trim()).filter(Boolean);
    const next = [...value];
    for (const item of items) if (!next.some((x) => x.toLowerCase() === item.toLowerCase())) next.push(item);
    onChange(next.slice(0, 30));
    setText("");
  };
  return (
    <div className={d.chips}>
      {value.map((v) => (
        <span key={v} className={d.chip}>
          {v}
          <button type="button" aria-label={`Remove ${v}`} onClick={() => onChange(value.filter((x) => x !== v))}>×</button>
        </span>
      ))}
      <input
        className={d.chipInput}
        aria-label="Add an industry"
        placeholder="Type, then Enter or pick below"
        value={text}
        onChange={(e) => (e.target.value.includes(",") ? add(e.target.value) : setText(e.target.value))}
        onKeyDown={(e) => {
          if (e.key === "Enter") { e.preventDefault(); if (text.trim()) add(text); }
          else if (e.key === "Backspace" && !text && value.length) onChange(value.slice(0, -1));
        }}
      />
    </div>
  );
}

type FieldErrors = Record<string, string>;

function CampaignForm({ campaign, onSaved, onCancel }: { campaign?: Campaign; onSaved: (c: Campaign) => void; onCancel: () => void }) {
  const [name, setName] = useState(campaign?.name ?? "");
  const [description, setDescription] = useState(campaign?.description ?? "");
  const [ctry, setCtry] = useState(campaign?.target_country_code ?? "ID");
  const [language, setLanguage] = useState<string>(campaign?.preferred_language ?? "");
  const [cities, setCities] = useState<string[]>(campaign?.target_cities ?? []);
  const [industries, setIndustries] = useState<string[]>(campaign?.target_industries ?? []);
  const [leadLimit, setLeadLimit] = useState(String(campaign?.lead_limit ?? 50));
  const [minScore, setMinScore] = useState(String(campaign?.min_score ?? 60));
  const [errors, setErrors] = useState<FieldErrors>({});
  const act = useAction();
  const options = useLoad(() => agentApi<{ data: Industries }>("campaigns/industries").then((r) => r.data), []);
  const lang = language || (ctry === "ID" ? "id" : "en");

  // suggestions in the campaign's language, from the agent's own industry list
  const [hint, setHint] = useState("");
  const suggestions = useMemo(() => {
    const all = options.data?.industries ?? [];
    const label = (x: { id: string; en: string }) => (lang === "en" ? x.en : x.id);
    const taken = new Set(industries.map((x) => x.toLowerCase()));
    const t = hint.trim().toLowerCase();
    const pick = t
      ? all.filter((x) => [x.id, x.en, ...(x.aliases ?? [])].some((s) => s.toLowerCase().includes(t)))
      : all.filter((x) => (options.data?.starters ?? []).includes(x.id));
    return pick.map(label).filter((x, i, arr) => !taken.has(x.toLowerCase()) && arr.indexOf(x) === i).slice(0, 10);
  }, [options.data, industries, hint, lang]);
  const noPlaces = useMemo(() => {
    const all = options.data?.industries ?? [];
    return industries.filter((x) => all.some((o) => (o.id.toLowerCase() === x.toLowerCase() || o.en.toLowerCase() === x.toLowerCase()) && !o.places));
  }, [options.data, industries]);

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    setErrors({});
    act.run("save", async () => {
      // an industry typed but not yet confirmed with Enter still counts
      const typed = hint.trim();
      const targetIndustries = typed && !industries.some((x) => x.toLowerCase() === typed.toLowerCase()) ? [...industries, typed] : industries;
      const body = {
        name: name.trim(), description: description.trim() || null, target_country_code: ctry, target_cities: cities, target_industries: targetIndustries,
        lead_limit: Number(leadLimit), min_score: Number(minScore), ...(language ? { preferred_language: language } : {}),
      };
      try {
        const r = campaign
          ? await agentApi<{ data: Campaign }>(`campaigns/${campaign.id}`, { method: "PATCH", body })
          : await agentApi<{ data: Campaign }>("campaigns", { method: "POST", body });
        onSaved(r.data);
      } catch (err) {
        if (err instanceof AgentError && err.code === "VALIDATION_ERROR" && Array.isArray(err.details)) {
          setErrors(Object.fromEntries((err.details as { path: string; message: string }[]).map((x) => [x.path, x.message])));
          throw new Error("Check the highlighted fields.");
        }
        throw err;
      }
    });
  };
  const fieldError = (k: string) => errors[k] && <span className={`${d.note} ${d.danger}`}>{errors[k]}</span>;

  return (
    <form className={a.form} onSubmit={save}>
      <label className={d.field}><span className={d.label}>Name</span>
        <input className={d.input} required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Dental clinics in Jakarta" aria-invalid={!!errors.name || undefined} />
        {fieldError("name")}
      </label>
      <label className={d.field}><span className={d.label}>Description (optional)</span>
        <textarea className={d.textarea} maxLength={1000} value={description} onChange={(e) => setDescription(e.target.value)} />
      </label>
      <div className={d.row}>
        <label className={d.field}><span className={d.label}>Country</span>
          <select className={a.select} value={ctry} onChange={(e) => setCtry(e.target.value)}>
            {COUNTRIES.map(([code, n]) => <option key={code} value={code}>{n}</option>)}
            {!COUNTRIES.some(([code]) => code === ctry) && <option value={ctry}>{ctry}</option>}
          </select>
          {fieldError("target_country_code")}
        </label>
        <label className={d.field}><span className={d.label}>Message language</span>
          <select className={a.select} value={language} onChange={(e) => setLanguage(e.target.value)}>
            <option value="">Automatic ({ctry === "ID" ? "Indonesian" : "English"})</option>
            <option value="id">Indonesian</option>
            <option value="en">English</option>
          </select>
        </label>
      </div>
      <div className={d.field}>
        <span className={d.label}>Cities<span className={d.faint}>empty = the whole country</span></span>
        <Chips value={cities} onChange={setCities} label="Add a city" />
        <span className={d.note}>Big cities work alone. Add the state when a name is shared, e.g. “Portland, Oregon”.</span>
      </div>
      <div className={d.field}>
        <span className={d.label}>Industries</span>
        <IndustryInput value={industries} onChange={setIndustries} text={hint} setText={setHint} />
        {suggestions.length > 0 && (
          <div className={a.suggest} aria-label={hint.trim() ? "Matching industries" : "Common industries"}>
            {suggestions.map((s) => <button key={s} type="button" onClick={() => { setIndustries([...industries, s]); setHint(""); }}>+ {s}</button>)}
          </div>
        )}
        {noPlaces.length > 0 && <span className={d.note}>{noPlaces.join(", ")}: not on the map, so only web search finds these.</span>}
        {fieldError("target_industries")}
      </div>
      <div className={d.row}>
        <label className={d.field}><span className={d.label}>Lead limit</span>
          <input className={d.input} type="number" min={1} max={1000} required value={leadLimit} onChange={(e) => setLeadLimit(e.target.value)} />
          {fieldError("lead_limit")}
        </label>
        <label className={d.field}><span className={d.label}>Minimum score to qualify</span>
          <input className={d.input} type="number" min={0} max={100} required value={minScore} onChange={(e) => setMinScore(e.target.value)} />
          {fieldError("min_score")}
        </label>
      </div>
      <ErrorLine error={act.error} />
      <div className={d.actions}>
        <button className="btn btn-primary btn-sm" disabled={!!act.busy}>{act.busy ? "Saving…" : campaign ? "Save changes" : "Create campaign"}</button>
        <button type="button" className={d.textBtn} onClick={onCancel}>Cancel</button>
      </div>
    </form>
  );
}
