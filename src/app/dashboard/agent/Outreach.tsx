"use client";
import { useState } from "react";
import d from "../dash.module.css";
import { Empty } from "../ui";
import a from "./agent.module.css";
import { AgentError, agentApi, author, CHANNEL, country, DRAFT_STATUS, EVENT, fmtAgo, fmtDateTime, sendHint, SUPPRESSION, type Draft, type Log, type Page, type Sending } from "./lib";
import { CopyButton, ErrorLine, LoadError, Notice, Skeleton, Steps, Tag, useAction, useAgent, useLoad, useReviewer, ReviewerField, type Filter } from "./parts";

const TABS: [string, string][] = [["pending_approval", "To approve"], ["approved", "Approved"], ["failed", "Failed"], ["sent", "Sent"], ["rejected", "Rejected"], ["", "All"]];

export default function Outreach({ id, filter }: { id: string | null; filter: Filter }) {
  const { open } = useAgent();
  const [tab, setTab] = useState(filter.status ?? "pending_approval");
  const list = useLoad(() => agentApi<Page<Draft>>("outreach", { query: { status: tab, limit: 100 } }), [tab]);
  const rows = list.data?.data ?? [];

  return (
    <div className={a.split}>
      <section className={a.listCol} aria-label="Messages">
        <div className={`${d.tabs} ${a.tabsScroll}`} role="tablist">
          {TABS.map(([value, label]) => (
            <button key={value} type="button" role="tab" className={d.tab} aria-selected={tab === value} onClick={() => setTab(value)}>{label}</button>
          ))}
        </div>
        {list.error ? <LoadError error={list.error} retry={list.reload} /> : !list.data ? <Skeleton /> : rows.length === 0 ? (
          <Empty title="Nothing here" body={tab === "pending_approval" ? "Drafts written from a lead wait here for approval." : "No messages with this status."} />
        ) : (
          <div className={d.list}>
            {rows.map((x) => (
              <button key={x.id} type="button" className={d.listRow} aria-current={x.id === id} onClick={() => open("outreach", x.id, { status: tab })} style={{ gridTemplateColumns: "minmax(0, 1fr) auto" }}>
                <span className={a.rowTitle}>{x.lead?.business_name ?? "Lead"}</span>
                <span className={d.faint}>{fmtAgo(x.created_at)}</span>
                <span className={a.rowMeta}>
                  <Tag map={DRAFT_STATUS} value={x.status} />
                  {CHANNEL[x.channel] ?? x.channel}{x.subject ? ` · ${x.subject}` : ""}
                </span>
              </button>
            ))}
          </div>
        )}
      </section>
      <section className={a.detailCol} aria-label="Message">
        {id ? <DraftView key={id} id={id} reloadList={list.reload} /> : <Empty title="Pick a message" body="Edit it, approve it, then send it. Nothing goes out on its own." />}
      </section>
    </div>
  );
}

const STEPS = ["Review and edit", "Approve", "Send", "Recorded as sent"];
const STEP_OF: Record<string, number> = { pending_approval: 0, approved: 2, sending: 2, failed: 2, sent: 4 };

function DraftView({ id, reloadList }: { id: string; reloadList: () => void }) {
  const { open, refreshCounts } = useAgent();
  const draft = useLoad(() => agentApi<{ data: Draft }>(`outreach/${id}`).then((r) => r.data), [id], (x) => x.status === "sending");
  const sending = useLoad(() => agentApi<{ data: Sending }>("outreach/sending").then((r) => r.data), []);
  const refresh = async () => { await draft.reload(); await sending.reload(); reloadList(); refreshCounts(); };

  if (draft.error) return <LoadError error={draft.error} retry={draft.reload} title="Could not load this message" />;
  if (!draft.data) return <Skeleton />;
  const x = draft.data;
  const email = x.channel === "email";
  const lastFailure = (x.logs ?? []).find((l) => l.event_type === "failed");
  const closed = ["sent", "rejected", "cancelled"].includes(x.status);

  return (
    <>
      <div className={a.stack}>
        <h2 className={a.title}>{x.subject || `${CHANNEL[x.channel] ?? x.channel} message`}</h2>
        <div className={a.meta}>
          <Tag map={DRAFT_STATUS} value={x.status} />
          {x.lead && <button type="button" className={a.linkBtn} onClick={() => open("leads", x.lead!.id)}>{x.lead.business_name}</button>}
          <span>{[x.lead?.city, country(x.lead?.country_code ?? null)].filter(Boolean).join(", ")}</span>
          <span className={a.small}>{CHANNEL[x.channel] ?? x.channel} · {x.language === "en" ? "English" : "Indonesian"} · {author(x.generated_by_model)}</span>
        </div>
      </div>
      {x.status !== "rejected" && x.status !== "cancelled" && <Steps labels={STEPS} current={STEP_OF[x.status] ?? 0} />}
      {x.suppressed && <Notice tone="bad"><strong>Do not contact.</strong> This lead or address is on the do-not-contact list ({SUPPRESSION[x.suppressed.reason] ?? x.suppressed.reason}). It cannot be approved or sent.</Notice>}

      {x.status === "pending_approval" && <PendingPanel draft={x} onChanged={refresh} />}
      {x.status === "approved" && <ApprovedPanel draft={x} sending={sending.data} lastFailure={lastFailure} onChanged={refresh} />}
      {x.status === "sending" && <Notice><strong>Sending…</strong><span>The mail server is being contacted. This page updates by itself.</span></Notice>}
      {x.status === "failed" && <FailedPanel draft={x} sending={sending.data} lastFailure={lastFailure} onChanged={refresh} />}
      {closed && (
        <div className={a.panel}>
          <span className={a.nextLabel}>Decision</span>
          <p>
            {x.status === "sent" ? `Sent ${fmtDateTime(x.sent_at)}` : x.status === "rejected" ? "Rejected" : "Cancelled"}
            {x.reviewed_by ? ` · reviewed by ${x.reviewed_by}` : ""}
          </p>
          {x.rejection_reason && <p className={d.muted}>Reason: {x.rejection_reason}</p>}
        </div>
      )}

      {x.status !== "pending_approval" && (
        <section className={a.block} aria-labelledby="text-title">
          <div className={a.blockHead}>
            <h3 id="text-title" className={a.h2}>Message</h3>
            <span className={a.small}>To {x.recipient ?? "—"}</span>
          </div>
          {email && x.subject && <p><span className={d.faint}>Subject </span>{x.subject}</p>}
          <div className={a.message}>{x.body}</div>
        </section>
      )}

      <History logs={x.logs ?? []} />
    </>
  );
}

function PendingPanel({ draft, onChanged }: { draft: Draft; onChanged: () => Promise<void> }) {
  const email = draft.channel === "email";
  const [recipient, setRecipient] = useState(draft.recipient ?? "");
  const [subject, setSubject] = useState(draft.subject ?? "");
  const [body, setBody] = useState(draft.body);
  const [saved, setSaved] = useState("");
  const [checked, setChecked] = useState(false);
  const [reason, setReason] = useState("");
  const reviewer = useReviewer();
  const edit = useAction();
  const decide = useAction();
  const dirty = recipient !== (draft.recipient ?? "") || subject !== (draft.subject ?? "") || body !== draft.body;

  const save = () => edit.run("save", async () => {
    await agentApi(`outreach/${draft.id}`, { method: "PATCH", body: { body, recipient: recipient.trim() || null, ...(email ? { subject: subject.trim() || null } : {}) } });
    setSaved("Saved."); await onChanged();
  });
  const approve = () => decide.run("approve", async () => {
    reviewer.remember();
    if (dirty) await agentApi(`outreach/${draft.id}`, { method: "PATCH", body: { body, recipient: recipient.trim() || null, ...(email ? { subject: subject.trim() || null } : {}) } });
    await agentApi(`outreach/${draft.id}/approve`, { method: "POST", body: { reviewer: reviewer.name.trim() } });
    await onChanged();
  });
  const reject = () => decide.run("reject", async () => {
    reviewer.remember();
    await agentApi(`outreach/${draft.id}/reject`, { method: "POST", body: { reviewer: reviewer.name.trim(), reason: reason.trim() } });
    await onChanged();
  });

  return (
    <>
      <section className={a.block} aria-labelledby="edit-title">
        <h3 id="edit-title" className={a.h2}>Review and edit</h3>
        <form className={a.form} onSubmit={(e) => { e.preventDefault(); save(); }}>
          <label className={d.field}><span className={d.label}>{email ? "Recipient e-mail" : "Recipient WhatsApp number"}</span>
            <input className={d.input} value={recipient} maxLength={200} placeholder={email ? "name@business.com" : "+62812…"} onChange={(e) => { setRecipient(e.target.value); setSaved(""); }} />
            <span className={d.note}>{draft.recipient ? "Taken from the business's public details. Check it before approving." : "No public contact on record. Add the business's official contact."}</span>
          </label>
          {email && (
            <label className={d.field}><span className={d.label}>Subject</span>
              <input className={d.input} value={subject} maxLength={200} onChange={(e) => { setSubject(e.target.value); setSaved(""); }} />
            </label>
          )}
          <label className={d.field}><span className={d.label}>Message</span>
            <textarea className={d.textarea} style={{ minHeight: 280, lineHeight: "24px" }} maxLength={5000} required value={body} onChange={(e) => { setBody(e.target.value); setSaved(""); }} />
            <span className={d.note}>Keep the opt-out sentence at the end.</span>
          </label>
          <ErrorLine error={edit.error} />
          <div className={d.actions}>
            <button className="btn btn-outline btn-sm" disabled={!dirty || !!edit.busy}>{edit.busy ? "Saving…" : "Save changes"}</button>
            {saved && <span className={d.muted} role="status">{saved}</span>}
          </div>
        </form>
      </section>

      <section className={a.next} aria-labelledby="approve-title">
        <span className={a.nextLabel}>Approve</span>
        <p id="approve-title" className={a.h2}>Approving does not send anything</p>
        <p className={d.muted}>After approval the message waits for a separate send. {dirty ? "Your unsaved edits are saved first." : ""}</p>
        <form className={a.form} onSubmit={(e) => { e.preventDefault(); approve(); }}>
          <ReviewerField value={reviewer.name} onChange={reviewer.setName} />
          <label className={a.guard}>
            <input type="checkbox" required checked={checked} onChange={(e) => setChecked(e.target.checked)} disabled={!!draft.suppressed} />
            <span>I have read this message, it is accurate, and the recipient is right.</span>
          </label>
          <div><button className="btn btn-primary btn-sm" disabled={!!decide.busy || !!draft.suppressed}>{decide.busy === "approve" ? "Approving…" : "Approve message"}</button></div>
        </form>
        <details className={a.details}>
          <summary>Reject this draft</summary>
          <form className={a.form} onSubmit={(e) => { e.preventDefault(); reject(); }}>
            <label className={d.field}><span className={d.label}>Reason</span>
              <input className={d.input} required minLength={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. too generic, lead is not a fit" />
            </label>
            <div><button className="btn btn-sm btn-danger" disabled={!!decide.busy || !reviewer.name.trim()}>{decide.busy === "reject" ? "Rejecting…" : "Reject draft"}</button></div>
          </form>
        </details>
        <ErrorLine error={decide.error} />
      </section>
    </>
  );
}

function sendErrorText(e: unknown) {
  if (!(e instanceof AgentError)) return e instanceof Error ? e.message : "Something went wrong.";
  const x = e.details;
  if (e.code === "DAILY_LIMIT_REACHED") return `Daily limit reached: ${x.sent_last_24h} of ${x.limit} e-mails in the last 24 hours. Try later or send it yourself.`;
  if (e.code === "RECENTLY_CONTACTED") return `This lead was contacted ${fmtDateTime(String(x.last_sent_at))}. The minimum gap is ${x.min_days} days, so the next message can go from ${fmtDateTime(String(x.next_allowed_at))}.`;
  if (e.code === "SENDING_DISABLED") return "Automatic sending is off on the agent server. Send it yourself, then mark it sent.";
  if (e.code === "AGENT_TIMEOUT") return "The agent did not answer in time. Reload before trying again: the e-mail may have gone out.";
  return e.message;
}

function SendBox({ draft, sending, retry, onChanged }: { draft: Draft; sending: Sending; retry?: boolean; onChanged: () => Promise<void> }) {
  const [checked, setChecked] = useState(false);
  const reviewer = useReviewer();
  const act = useAction();
  const out = sending.remaining <= 0;
  const send = () => act.run("send", async () => {
    reviewer.remember();
    try { await agentApi(`outreach/${draft.id}/send`, { method: "POST", body: { reviewer: reviewer.name.trim() } }); }
    finally { await onChanged(); }
  });
  // SEND_FAILED / SEND_UNCERTAIN are explained from the history (Last attempt) after the reload
  const shown = act.error instanceof AgentError && ["SEND_FAILED", "SEND_UNCERTAIN"].includes(act.error.code) ? null : act.error;
  return (
    <form className={a.form} onSubmit={(e) => { e.preventDefault(); send(); }}>
      <p className={a.small}>{sending.sent_last_24h} of {sending.daily_limit} automatic e-mails used in the last 24 hours · at least {sending.min_days_between_messages} days between messages to the same lead.</p>
      {out && <Notice tone="warn">Today&apos;s limit is used up. Send it yourself below, or wait.</Notice>}
      <ReviewerField value={reviewer.name} onChange={reviewer.setName} />
      <label className={a.guard}>
        <input type="checkbox" required checked={checked} onChange={(e) => setChecked(e.target.checked)} disabled={out} />
        <span>Send now to <strong>{draft.recipient}</strong> from {sending.from}.</span>
      </label>
      {shown ? <p className={d.danger} role="alert">{sendErrorText(shown)}</p> : null}
      <div><button className="btn btn-primary btn-sm" disabled={!!act.busy || out}>{act.busy ? "Sending… (up to a minute)" : retry ? "Send again" : "Send e-mail now"}</button></div>
      {sending.warnings.includes("company_address_missing") && <span className={d.note}>No postal address is set on the agent (OUTREACH_COMPANY_ADDRESS). Anti-spam rules in some countries, the US included, require one.</span>}
    </form>
  );
}

function ManualSend({ draft, onChanged }: { draft: Draft; onChanged: () => Promise<void> }) {
  const [note, setNote] = useState("");
  const reviewer = useReviewer();
  const act = useAction();
  const email = draft.channel === "email";
  const mark = () => act.run("mark", async () => {
    reviewer.remember();
    await agentApi(`outreach/${draft.id}/mark-sent`, { method: "POST", body: { reviewer: reviewer.name.trim(), ...(note.trim() ? { note: note.trim() } : {}) } });
    await onChanged();
  });
  const wa = !email && draft.recipient ? `https://wa.me/${draft.recipient.replace(/[^\d]/g, "")}?text=${encodeURIComponent(draft.body)}` : null;
  return (
    <div className={a.stack}>
      <p className={d.muted}>Copy the text, send it from your own {email ? "mailbox" : "WhatsApp"}, then record it here.</p>
      <div className={a.inline}>
        {email && draft.subject && <CopyButton text={draft.subject} label="Copy subject" />}
        <CopyButton text={draft.body} label="Copy message" />
        {draft.recipient && <CopyButton text={draft.recipient} label="Copy recipient" />}
        {wa && <a className="btn btn-outline btn-sm" href={wa} target="_blank" rel="noopener noreferrer">Open WhatsApp</a>}
      </div>
      <form className={a.form} onSubmit={(e) => { e.preventDefault(); mark(); }}>
        <ReviewerField value={reviewer.name} onChange={reviewer.setName} />
        <label className={d.field}><span className={d.label}>Note (optional)</span>
          <input className={d.input} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder={`e.g. sent from my own ${email ? "Gmail" : "WhatsApp"}`} />
        </label>
        <ErrorLine error={act.error} />
        <div><button className="btn btn-outline btn-sm" disabled={!!act.busy}>{act.busy ? "Recording…" : "Mark as sent"}</button></div>
      </form>
    </div>
  );
}

function LastFailure({ log }: { log: Log | undefined }) {
  if (!log) return null;
  return (
    <Notice tone="bad">
      <strong>Last automatic attempt failed · {fmtDateTime(log.occurred_at)}</strong>
      <span>{sendHint(log.details as { delivered?: unknown; code?: unknown; permanent?: unknown })}</span>
      {log.details?.message && <span className={a.mono}>{log.details.message}</span>}
    </Notice>
  );
}

function RejectLater({ draft, onChanged }: { draft: Draft; onChanged: () => Promise<void> }) {
  const [reason, setReason] = useState("");
  const reviewer = useReviewer();
  const act = useAction();
  return (
    <details className={a.details}>
      <summary>Don&apos;t send it: reject</summary>
      <form className={a.form} onSubmit={(e) => { e.preventDefault(); act.run("reject", async () => { reviewer.remember(); await agentApi(`outreach/${draft.id}/reject`, { method: "POST", body: { reviewer: reviewer.name.trim(), reason: reason.trim() } }); await onChanged(); }); }}>
        <ReviewerField value={reviewer.name} onChange={reviewer.setName} />
        <label className={d.field}><span className={d.label}>Reason</span>
          <input className={d.input} required minLength={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
        </label>
        <ErrorLine error={act.error} />
        <div><button className="btn btn-sm btn-danger" disabled={!!act.busy}>{act.busy ? "Rejecting…" : "Reject"}</button></div>
      </form>
    </details>
  );
}

function ApprovedPanel({ draft, sending, lastFailure, onChanged }: { draft: Draft; sending: Sending | null; lastFailure?: Log; onChanged: () => Promise<void> }) {
  const auto = draft.channel === "email" && !!sending?.available && !draft.suppressed;
  return (
    <section className={a.next} aria-labelledby="send-title">
      <span className={a.nextLabel}>Send</span>
      <p id="send-title" className={a.h2}>{auto ? "Approved. Send it when you are ready" : "Approved. Send it yourself"}</p>
      <LastFailure log={lastFailure} />
      {auto && sending ? (
        <>
          <SendBox draft={draft} sending={sending} onChanged={onChanged} />
          <details className={a.details}><summary>Send it yourself instead</summary><ManualSend draft={draft} onChanged={onChanged} /></details>
        </>
      ) : (
        <>
          <ManualSend draft={draft} onChanged={onChanged} />
          <p className={a.small}>{draft.channel === "email" ? "Automatic e-mail is off on the agent server, so e-mail is sent by hand for now." : "WhatsApp messages are always sent by hand."}</p>
        </>
      )}
      <RejectLater draft={draft} onChanged={onChanged} />
    </section>
  );
}

function FailedPanel({ draft, sending, lastFailure, onChanged }: { draft: Draft; sending: Sending | null; lastFailure?: Log; onChanged: () => Promise<void> }) {
  return (
    <section className={a.next} aria-labelledby="fail-title">
      <span className={a.nextLabel} style={{ color: "var(--danger)" }}>Check delivery</span>
      <p id="fail-title" className={a.h2}>Check the mailbox before sending again</p>
      <LastFailure log={lastFailure} />
      <p className={d.muted}>Open the Sent folder of {sending?.from ?? "the sending mailbox"}. If the e-mail is there, mark it sent. If not, send it again.</p>
      <ManualSend draft={draft} onChanged={onChanged} />
      {sending?.available && (
        <details className={a.details}><summary>It is not in the Sent folder: send again</summary><SendBox draft={draft} sending={sending} retry onChanged={onChanged} /></details>
      )}
      <RejectLater draft={draft} onChanged={onChanged} />
    </section>
  );
}

function History({ logs }: { logs: Log[] }) {
  return (
    <section className={a.block} aria-labelledby="hist-title">
      <h3 id="hist-title" className={a.h2}>History</h3>
      {logs.length ? (
        <ul className={a.items}>
          {logs.map((l) => (
            <li key={l.id}>
              <span className={a.inline}>
                <strong>{EVENT[l.event_type] ?? l.event_type}</strong>
                {l.provider && <span className={a.small}>{l.provider === "smtp" ? (l.event_type === "failed" ? "automatic attempt" : "sent automatically") : "recorded by hand"}</span>}
              </span>
              <span className={a.small}>
                {fmtDateTime(l.occurred_at)}{l.recipient ? ` · ${l.recipient}` : ""}
                {l.details?.recorded_by || l.details?.sent_by || l.details?.attempted_by ? ` · by ${l.details.recorded_by ?? l.details.sent_by ?? l.details.attempted_by}` : ""}
              </span>
              {(l.details?.note || l.details?.notes) && <span className={d.muted}>{l.details.note ?? l.details.notes}</span>}
            </li>
          ))}
        </ul>
      ) : <p className={a.small}>Nothing sent or recorded yet.</p>}
    </section>
  );
}
