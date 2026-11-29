"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowRight, ArrowUpRight, Pause, Play, Plus, RotateCw, Trash2 } from "lucide-react";
import type { StoredLead } from "../lib/jarvis-runtime";
import {
  LEAD_FILTERS, LEAD_OUTCOMES, LEAD_STATUS_LABEL, annieEconomics, isRepeat, leadCounts, leadKind, leadOutcome, leadStatus, leadTrail, matchesFilter, vettingChecklist,
  type LeadEvent, type LeadFilter, type LeadOutcome, type LeadStatus, type OutcomeEvent, type RevenueModel,
} from "../lib/lead-workflow";
import type { AnnieMail } from "../lib/annie-delivery";
import {
  DEAL_STAGES, EMPTY_CRITERIA, EMPTY_DEAL, PROPERTY_TYPES, analyzeDeal, checkCriteria, criteriaSetCount, num, verdict,
  type DealCriteria, type DealInput, type DealStage, type SavedDeal,
} from "../lib/real-estate-math";
import type { useWorkforce } from "./use-workforce";
import SceneDeck from "./scene-deck";
import JarvisOverlay from "./jarvis-overlay";
import AskJarvis from "./ask-jarvis";
import s from "./life-mode.module.css";
import f from "./finance-mode.module.css";
import r from "./real-estate-mode.module.css";

/* My-deal business storage (on this device, as before). */
const CRITERIA_KEY = "jarvis-real-estate-criteria-v1";
const DEALS_KEY = "jarvis-real-estate-deals-v1";
/* Where the nightly lead run works (it reports back by email; JARVIS can't read these sheets). */
const MASTER_SHEET = "https://claude.ai/artifact/MhrA1b7tcEP25nWeHbAuA7";
const ANNIE_SHEET = "https://docs.google.com/spreadsheets/d/1-1kW5dCvwWapZnBbexlku14jlTFTe5W52UKf4FDocak";
const NIGHTLY_SCHEDULE = "5:47 AM ET";

type Deal = SavedDeal & { sourceLeadKey?: string; notes?: string };
type LeadsPayload = {
  updatedAt: string | null; total: number; processedFiles: number; leads: StoredLead[]; events?: LeadEvent[]; mail?: AnnieMail; routing: "WEEKDAY" | "WEEKEND";
  outcomes?: OutcomeEvent[]; revenue?: RevenueModel; sheet?: { syncedAt: string | null; tabs: string[]; count: number; error: string | null };
};
type Workforce = ReturnType<typeof useWorkforce>;
type Sheet = { kind: "lead"; key: string } | { kind: "deal"; id: string } | null;

const money = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? "—" : v.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }));
const pct = (v: number | null | undefined) => (v == null ? "—" : `${v.toFixed(1)}%`);
const when = (v?: string | null) => {
  const t = Date.parse(v ?? "");
  return Number.isFinite(t) ? new Date(t).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "—";
};
const day = (v?: string | null) => {
  const t = Date.parse(v ?? "");
  return Number.isFinite(t) ? new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric" }).toUpperCase() : (v || "—");
};
const STATE_LABEL: Record<string, string> = { running: "WORKING", idle: "ON STANDBY", queued: "QUEUED", blocked: "BLOCKED", failed: "FAILED", offline: "OFFLINE", setup: "SETUP", paused: "PAUSED" };
const STAGE_TRAIL: Array<{ label: string; stages: DealStage[] }> = [
  { label: "FIND", stages: ["NEW"] }, { label: "ANALYZE", stages: ["ANALYZING"] }, { label: "OFFER", stages: ["OFFER SENT", "UNDER CONTRACT"] },
  { label: "REHAB", stages: [] }, { label: "SELL", stages: [] }, { label: "PROFIT", stages: [] },
];

function Tag({ children, tone = "" }: { children: React.ReactNode; tone?: "" | "warn" | "live" | "bad" }) {
  return <span className={`${r.tag} ${tone ? r[`tag_${tone}`] : ""}`}>{children}</span>;
}

/**
 * REAL ESTATE mode: two businesses in one JARVIS room.
 * Annie lead business (Overview · Leads · Annie) and my own deals (Analyze · Pipeline · Criteria).
 * JARVIS finds, organizes and drafts; Dwight approves anything that leaves.
 */
export default function RealEstateMode({ workforce }: { workforce: Workforce }) {
  const [data, setData] = useState<LeadsPayload | null>(null);
  const [failed, setFailed] = useState(false);
  const [filter, setFilter] = useState<LeadFilter>("ALL");
  const [sheet, setSheet] = useState<Sheet>(null);
  const [criteria, setCriteria] = useState<DealCriteria>(EMPTY_CRITERIA);
  const [deals, setDeals] = useState<Deal[]>([]);
  const [deal, setDeal] = useState<DealInput>(EMPTY_DEAL);
  const [sort, setSort] = useState<"PROFIT" | "ROI" | "NEWEST" | "STAGE">("PROFIT");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [closeAmount, setCloseAmount] = useState("");
  const [feeDraft, setFeeDraft] = useState<string | null>(null);

  const load = useCallback(async (refresh = false) => {
    try {
      const response = await fetch(`/api/leads?workflow=1&limit=2000${refresh ? "&refresh=1" : ""}`, { cache: "no-store" });
      if (!response.ok) throw new Error("unavailable");
      setData((await response.json()) as LeadsPayload);
      setFailed(false);
    } catch { setFailed(true); }
  }, []);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => { if (!document.hidden) void load(); }, 60_000);
    try { const c = JSON.parse(localStorage.getItem(CRITERIA_KEY) ?? "null"); if (c && typeof c.areas === "string") setCriteria({ ...EMPTY_CRITERIA, ...c }); } catch { /* defaults */ }
    try { const d = JSON.parse(localStorage.getItem(DEALS_KEY) ?? "[]"); if (Array.isArray(d)) setDeals(d.filter((x) => x && typeof x.id === "string")); } catch { /* none */ }
    return () => window.clearInterval(timer);
  }, [load]);

  useEffect(() => { if (!notice) return; const t = window.setTimeout(() => setNotice(""), 5000); return () => window.clearTimeout(t); }, [notice]);

  const saveDeals = (next: Deal[]) => { setDeals(next); try { localStorage.setItem(DEALS_KEY, JSON.stringify(next)); } catch { setNotice("Couldn't save on this device."); } };
  const saveCriteria = (next: DealCriteria) => { setCriteria(next); try { localStorage.setItem(CRITERIA_KEY, JSON.stringify(next)); } catch { setNotice("Couldn't save on this device."); } };

  async function setStatus(keys: string[], status: LeadStatus) {
    setBusy(true);
    try {
      const response = await fetch("/api/leads", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "SET_STATUS", keys, status }) });
      const body = (await response.json()) as { ok?: boolean; events?: LeadEvent[]; error?: string };
      if (body.ok && body.events) setData((d) => (d ? { ...d, events: body.events } : d));
      else setNotice(body.error ?? "Couldn't save that.");
      return Boolean(body.ok);
    } finally { setBusy(false); }
  }

  async function post(payload: Record<string, unknown>) {
    setBusy(true);
    try {
      const response = await fetch("/api/leads", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      const body = (await response.json()) as { ok?: boolean; error?: string; outcomes?: OutcomeEvent[]; revenue?: RevenueModel; sheet?: LeadsPayload["sheet"] };
      if (!body.ok) setNotice(body.error ?? body.sheet?.error ?? "Couldn't save that.");
      return body;
    } finally { setBusy(false); }
  }
  async function setOutcome(key: string, outcome: LeadOutcome) {
    const amount = outcome === "CLOSED" && closeAmount.trim() ? Number(closeAmount.replace(/[$,]/g, "")) : null;
    const body = await post({ action: "SET_OUTCOME", keys: [key], outcome, amount });
    if (body.ok && body.outcomes) { setData((d) => (d ? { ...d, outcomes: body.outcomes } : d)); setCloseAmount(""); setNotice(`Outcome recorded: ${outcome}.`); }
  }
  async function syncSheet() {
    const body = await post({ action: "SYNC_SHEET" });
    if (body.ok) { setNotice(`Read ${body.sheet?.count ?? 0} leads from Annie's sheet.`); await load(); }
  }

  async function draftForAnnie(keys: string[]) {
    setBusy(true);
    try {
      const response = await fetch("/api/leads", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "DRAFT_FOR_ANNIE", keys }) });
      const body = (await response.json()) as { ok?: boolean; events?: LeadEvent[]; error?: string; subject?: string };
      if (body.ok) { setNotice(`Draft created in your Gmail: "${body.subject}". Nothing was sent.`); await load(true); }
      else setNotice(body.error ?? "Couldn't create the draft.");
    } finally { setBusy(false); }
  }

  const leads = data?.leads ?? [];
  const events = data?.events ?? [];
  const outcomes = data?.outcomes ?? [];
  const revenue: RevenueModel = data?.revenue ?? { model: "PER_CLOSING", feePerClosing: null };
  const economics = annieEconomics(leads, outcomes, revenue);
  const sheetSync = data?.sheet;
  const nightlyCount = leads.filter((l) => l.origin === "NIGHTLY").length;
  const legalCount = leads.length - nightlyCount;
  const mail = data?.mail;
  const counts = useMemo(() => leadCounts(leads, events), [leads, events]);
  const maxArv = num(criteria.maxArvPercent);
  const scored = useMemo(() => deals.map((d) => { const result = analyzeDeal(d, maxArv); return { deal: d, result, verdict: verdict(checkCriteria(d, criteria, result)) }; }), [deals, criteria, maxArv]);
  const active = scored.filter((x) => x.deal.stage !== "PASSED");
  const best = [...active].filter((x) => x.result.ready).sort((a, b) => b.result.profit - a.result.profit)[0] ?? null;
  const ranked = useMemo(() => {
    const list = [...scored];
    if (sort === "PROFIT") list.sort((a, b) => (b.result.ready ? b.result.profit : -Infinity) - (a.result.ready ? a.result.profit : -Infinity));
    if (sort === "ROI") list.sort((a, b) => (b.result.roi ?? -Infinity) - (a.result.roi ?? -Infinity));
    if (sort === "NEWEST") list.sort((a, b) => b.deal.savedAt.localeCompare(a.deal.savedAt));
    if (sort === "STAGE") list.sort((a, b) => DEAL_STAGES.indexOf(a.deal.stage) - DEAL_STAGES.indexOf(b.deal.stage));
    return list;
  }, [scored, sort]);

  const agent = workforce.agents.find((a) => a.id === "DEAL_FINDER") ?? null;
  const agentState = agent ? workforce.states.get(agent.id) ?? "idle" : null;
  const agentPaused = workforce.paused.has("DEAL_FINDER");
  const latestReport = mail?.nightly[0] ?? null;
  const reportTotal = latestReport && [latestReport.hot, latestReport.warm, latestReport.watch].some((n) => n != null) ? (latestReport.hot ?? 0) + (latestReport.warm ?? 0) + (latestReport.watch ?? 0) : null;
  const latestDraft = mail?.drafts[0] ?? null;
  const latestSent = mail?.sent[0] ?? null;
  const ready = leads.filter((l) => leadStatus(l, events) === "READY_FOR_ANNIE");
  const visible = leads.filter((l) => matchesFilter(l, leadStatus(l, events), filter));
  const selectedLead = sheet?.kind === "lead" ? leads.find((l) => l.key === sheet.key) ?? null : null;
  const selectedDeal = sheet?.kind === "deal" ? scored.find((x) => x.deal.id === sheet.id) ?? null : null;

  function moveToPipeline(lead: StoredLead) {
    const already = deals.some((d) => d.sourceLeadKey === lead.key);
    if (!already) {
      const digits = (v?: string) => (v ?? "").replace(/[^0-9.]/g, "");
      const created: Deal = {
        ...EMPTY_DEAL, address: [lead.address, lead.city].filter(Boolean).join(", ") || lead.ownerOrEstate || "Address not confirmed",
        area: lead.city || lead.area || "", purchasePrice: digits(lead.price), beds: digits(lead.beds), baths: digits(lead.baths), sqft: digits(lead.sqft),
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, stage: "NEW", savedAt: new Date().toISOString(), sourceLeadKey: lead.key,
        notes: `From ${lead.leadType || "lead"} found ${lead.dateFound || "—"}. Source: ${lead.source || "—"}`,
      };
      saveDeals([created, ...deals]);
    }
    void setStatus([lead.key], "MOVED_TO_PIPELINE");
    setNotice(already ? "Already in your pipeline." : "Added to your pipeline as a new deal. No one was contacted.");
  }

  /* ───────── Lead Generator state (shared with the Floor and Mini Workforce) ───────── */
  const agentLine = (
    <section className={r.agent} aria-label="Lead Generator">
      <div className={r.agentHead}>
        <span className={s.kicker}>LEAD GENERATOR</span>
        <b className={`${r.state} ${r[`state_${agentState ?? "idle"}`] ?? ""}`}>{agentState ? STATE_LABEL[agentState] : "…"}</b>
        <div className={r.agentControls}>
          <button type="button" className={s.iconLink} disabled={workforce.busy || !agent} title={agentPaused ? "Resume (same as the Floor)" : "Pause (same as the Floor)"} aria-label={agentPaused ? "Resume Lead Generator" : "Pause Lead Generator"} onClick={() => void workforce.setAgentPaused("DEAL_FINDER", !agentPaused)}>
            {agentPaused ? <Play size={14} /> : <Pause size={14} />}
          </button>
          <button type="button" className={s.textLink} disabled={workforce.busy || agentPaused} title={agentPaused ? "Resume it first" : "Runs one real workforce cycle now"} onClick={() => void workforce.runCycle().then(() => load())}>
            <RotateCw size={11} /> RUN NOW
          </button>
        </div>
      </div>
      <p className={r.agentResult}>{agent?.lastResult || "No run recorded yet."}</p>
      <span className={s.meta}>LEGAL-NOTICE WORKER · LAST RUN {when(agent?.lastRanAt)} · {workforce.loopOn ? "EVERY 15 MIN" : "24/7 SCHEDULE OFF"} · NIGHTLY LIST {NIGHTLY_SCHEDULE}</span>
    </section>
  );

  /* ───────── 1 · OVERVIEW ───────── */
  const overview = (
    <div className={f.overview}>
      <header className={f.heroHead}>
        <span className={s.kicker}>{reportTotal != null ? "REAL ESTATE · LATEST NIGHTLY LIST" : "REAL ESTATE · LEGAL-NOTICE LEADS"}</span>
        {reportTotal != null ? <Tag tone="live">GMAIL REPORT</Tag> : <Tag>JARVIS LEAD STORE</Tag>}
      </header>
      <div className={f.hero}>
        <strong>{reportTotal ?? counts.total}</strong>
        <small className={f.fresh}>{latestReport && reportTotal != null
          ? `${latestReport.tab ?? "list"} · ${day(latestReport.at)} · ${latestReport.hot ?? "—"} HOT · ${latestReport.warm ?? "—"} WARM · ${latestReport.watch ?? "—"} WATCH`
          : `found by the Lead Generator · nightly report ${mail?.connected ? "not found in Gmail (45 days)" : "can't be checked (Google not connected)"}`}</small>
      </div>
      <dl className={f.secondary}>
        <div><dt>NEEDS VETTING</dt><dd>{counts.needsVetting}</dd><small>legal-notice leads</small></div>
        <div><dt>READY FOR ANNIE</dt><dd>{counts.ready}</dd><small>approved by you</small></div>
        <div><dt>DRAFT WAITING</dt><dd>{mail?.connected ? mail.drafts.length : "—"}</dd><small>{latestDraft ? `newest ${day(latestDraft.at)}` : mail?.connected ? "none in Gmail" : "can't verify"}</small></div>
        <div><dt>MY ACTIVE DEALS</dt><dd>{active.length}</dd><small>{deals.length - active.length} passed</small></div>
      </dl>
      <div className={r.split}>
        {agentLine}
        <section className={r.best} aria-label="Best current deal">
          <span className={s.kicker}>MY BEST CURRENT DEAL</span>
          {best ? (
            <button type="button" className={r.bestBody} onClick={() => setSheet({ kind: "deal", id: best.deal.id })}>
              <strong>{best.deal.address}</strong>
              <span>{money(best.result.profit)} EST. PROFIT · {pct(best.result.roi)} ROI · {best.deal.stage}</span>
            </button>
          ) : <p className={s.note}>No active deal with full numbers yet.</p>}
        </section>
      </div>
      <p className={r.routing}>{data?.routing === "WEEKEND" ? "WEEKEND · DWIGHT MODE — no Annie delivery; the full list goes to you." : "WEEKDAY · ANNIE MODE — the nightly run drafts Annie's email; you press send."}</p>
      <div className={s.command}><AskJarvis domain="SENTRYOPS" placeholder="Ask about leads, Annie or your deals…" /></div>
    </div>
  );

  /* ───────── 2 · LEADS ───────── */
  const leadRow = (lead: StoredLead) => {
    const st = leadStatus(lead, events);
    const facts = [lead.price, lead.beds && `${lead.beds} BD`, lead.baths && `${lead.baths} BA`, lead.sqft && `${lead.sqft} SQFT`].filter(Boolean).join(" · ");
    return (
      <button type="button" key={lead.key} className={r.lead} onClick={() => setSheet({ kind: "lead", key: lead.key })}>
        <span className={r.leadMain}>
          <strong>{[lead.address, lead.city].filter(Boolean).join(", ") || lead.ownerOrEstate || "Address not confirmed"}</strong>
          <small>{lead.origin === "NIGHTLY" ? `NIGHTLY · ${lead.tab ?? ""} · ` : "LEGAL NOTICE · "}{leadKind(lead)} · FOUND {day(lead.dateFound)}{lead.saleDate ? ` · SALE ${lead.saleDate}` : ""}{facts ? ` · ${facts}` : ""}</small>
        </span>
        <span className={r.leadTags}>
          {lead.status ? <Tag tone={/hot/i.test(lead.status) ? "bad" : /warm/i.test(lead.status) ? "warn" : ""}>{lead.status.toUpperCase()}</Tag> : null}
          {isRepeat(lead) ? <Tag tone="warn">REPEAT</Tag> : null}
          <Tag tone={st === "NEEDS_VETTING" ? "warn" : st === "PASSED" ? "bad" : st === "READY_FOR_ANNIE" || st === "DRAFTED_FOR_ANNIE" ? "live" : ""}>{LEAD_STATUS_LABEL[st]}</Tag>
        </span>
      </button>
    );
  };
  const leadsScene = (
    <div className={s.column}>
      <header className={s.sceneHead}>
        <span className={s.kicker}>ANNIE LEAD BUSINESS</span>
        <h2 className={s.sceneTitle}>LEADS</h2>
        <span className={s.meta}>{nightlyCount} NIGHTLY (ANNIE&apos;S SHEET{sheetSync?.syncedAt ? `, READ ${when(sheetSync.syncedAt)}` : ""}) · {legalCount} LEGAL-NOTICE</span>
      </header>
      <div className={r.flow} aria-label="Lead flow">
        <span><b>{counts.total}</b>FOUND</span><ArrowRight size={12} />
        <span><b>{counts.needsVetting}</b>NEEDS VETTING</span><ArrowRight size={12} />
        <span><b>{counts.ready}</b>READY FOR ANNIE</span><ArrowRight size={12} />
        <span><b>{counts.drafted}</b>DRAFTED</span>
      </div>
      <div className={s.kinds} role="group" aria-label="Filter leads">
        {LEAD_FILTERS.map((x) => <button key={x} type="button" aria-pressed={filter === x} onClick={() => setFilter(x)}>{x}</button>)}
      </div>
      <section className={s.block}>
        {visible.length ? visible.slice(0, 80).map(leadRow) : (
          <div className={s.emptyState}>
            <p>{leads.length ? "No leads match this filter." : "No legal-notice leads on file."}</p>
            <small>{leads.length ? "Try another filter." : "No nightly leads read from Annie's sheet yet, and no legal-notice PDFs in leadgen\\inbox."}</small>
          </div>
        )}
        {visible.length > 80 ? <p className={s.note}>Showing 80 of {visible.length}.</p> : null}
      </section>
      {sheetSync?.error ? (
        <div className={r.approve}>
          <small>{sheetSync.error}</small>
          {/reconnect|permission/i.test(sheetSync.error) ? <a className={s.engage} href="/api/integrations/google/connect">ALLOW READING ANNIE&apos;S SHEET</a> : null}
          <button type="button" className={s.textLink} disabled={busy} onClick={() => void syncSheet()}><RotateCw size={11} /> TRY AGAIN</button>
        </div>
      ) : null}
      <p className={s.footnote}>
        Nightly leads are read (read-only) from Annie&apos;s Google Sheet every 30 minutes; the run itself works in your{" "}
        <a className={s.textLink} href={MASTER_SHEET} target="_blank" rel="noopener noreferrer">MASTER SHEET <ArrowUpRight size={10} /></a>{" "}
        <button type="button" className={s.textLink} disabled={busy} onClick={() => void syncSheet()}><RotateCw size={10} /> READ NOW</button>
      </p>
    </div>
  );

  /* ───────── 3 · ANNIE ───────── */
  const history = [
    ...(mail?.nightly ?? []).map((m) => ({ at: m.at, what: `${m.tab ?? "Lead list"} · ${m.hot ?? "—"} hot / ${m.warm ?? "—"} warm / ${m.watch ?? "—"} watch`, state: "LIST READY", tone: "" as const })),
    ...(mail?.sent ?? []).map((m) => ({ at: m.at, what: m.subject, state: "SENT · VERIFIED", tone: "live" as const })),
    ...(mail?.drafts ?? []).map((m) => ({ at: m.at, what: m.subject, state: "DRAFT · NOT SENT", tone: "warn" as const })),
  ].sort((a, b) => (b.at ?? "").localeCompare(a.at ?? "")).slice(0, 14);
  const annieScene = (
    <div className={s.column}>
      <header className={s.sceneHead}>
        <span className={s.kicker}>ANNIE LEAD BUSINESS</span>
        <h2 className={s.sceneTitle}>ANNIE</h2>
        <span className={s.meta}>{data?.routing === "WEEKEND" ? "WEEKEND MODE · NO ANNIE DELIVERY · FULL LIST ROUTED TO YOU" : "ANNIE MODE · WEEKDAY DRAFT, YOU PRESS SEND"}</span>
      </header>

      <section className={f.move}>
        <span className={s.kicker}>LATEST DELIVERY</span>
        {!mail?.connected ? (
          <><strong>Can&apos;t verify.</strong><p>{mail?.note ?? "Loading…"}</p></>
        ) : latestDraft ? (
          <><strong>Draft ready · waiting for you to send</strong><p><b>DRAFT</b>{latestDraft.subject} · {when(latestDraft.at)}</p>
            <a className={s.textLink} href="https://mail.google.com/mail/u/0/#drafts" target="_blank" rel="noopener noreferrer">OPEN GMAIL DRAFTS <ArrowUpRight size={10} /></a></>
        ) : (
          <><strong>No draft waiting.</strong><p>{latestSent ? <><b>LAST SENT</b>{latestSent.subject} · {when(latestSent.at)}</> : "Nothing sent to Annie found in the last 90 days."}</p></>
        )}
        {latestReport ? <p><b>TONIGHT&apos;S LIST</b>{latestReport.tab ?? "—"} · {reportTotal ?? "—"} leads · {when(latestReport.at)}</p> : null}
      </section>

      <section className={s.block}>
        <h3>READY FOR ANNIE · FROM LEGAL NOTICES ({ready.length})</h3>
        {ready.length ? ready.map(leadRow) : <p className={s.note}>None. Mark a lead &quot;Ready for Annie&quot; in its detail to stage it here.</p>}
        {ready.length ? (
          <div className={r.approve}>
            <button type="button" className={s.engage} disabled={busy || !mail?.connected} onClick={() => void draftForAnnie(ready.map((l) => l.key))}>PREPARE GMAIL DRAFT ({ready.length})</button>
            <small>Creates a draft in your Gmail addressed to Annie. Nothing is sent; you review and send it.</small>
          </div>
        ) : null}
      </section>

      <section className={s.block}>
        <h3>HISTORY</h3>
        {history.length ? history.map((h, i) => (
          <div className={s.lineRow} key={`${h.at}-${i}`}><span className={s.meta}>{day(h.at)}</span><strong>{h.what}</strong><Tag tone={h.tone}>{h.state}</Tag></div>
        )) : <p className={s.note}>{mail?.connected ? "No lead lists, drafts or sends to Annie found in Gmail yet." : "Connect Google to JARVIS to see verified history."}</p>}
        {mail?.connected && mail.replies.length ? <p className={s.note}>Annie replied {mail.replies.length} time{mail.replies.length === 1 ? "" : "s"} in the last 60 days · latest “{mail.replies[0].subject}” {day(mail.replies[0].at)}.</p> : null}
      </section>

      <section className={s.block}>
        <h3>RESULTS · PAID PER CLOSING</h3>
        <dl className={s.telemetry}>
          <div><dt>DELIVERED</dt><dd>{economics.delivered}</dd></div>
          <div><dt>CONTACTED</dt><dd>{economics.contacted}</dd></div>
          <div><dt>CLOSINGS</dt><dd>{economics.closings}</dd></div>
          <div><dt>EARNED</dt><dd>{economics.closings ? money(economics.realized) : "$0"}</dd></div>
        </dl>
        <p className={s.note}>
          Delivered = leads in Annie&apos;s sheet. Contacted comes from her Contacted / Call Result columns or what you record on a lead. Earned counts only closings you record with the amount received.
          {economics.closeRate != null && economics.closings ? ` Close rate ${(economics.closeRate * 100).toFixed(1)}%.` : ""}
          {economics.valuePerLead != null ? ` ${money(economics.valuePerLead)} per lead delivered.` : ""}
          {economics.unpricedClosings ? ` ${economics.unpricedClosings} closing(s) have no amount yet.` : ""}
        </p>
        <div className={s.fieldRow}>
          <label>FEE PER CLOSING (EXPECTED) $<input inputMode="decimal" value={feeDraft ?? (revenue.feePerClosing != null ? String(revenue.feePerClosing) : "")} placeholder="not set" onChange={(e) => setFeeDraft(e.target.value)} /></label>
          <button type="button" className={s.textLink} disabled={busy || feeDraft == null} onClick={() => void post({ action: "SET_REVENUE", feePerClosing: feeDraft?.trim() ? Number(feeDraft.replace(/[$,]/g, "")) : null }).then((b) => { if (b.ok && b.revenue) { setData((d) => (d ? { ...d, revenue: b.revenue } : d)); setFeeDraft(null); } })}>SAVE</button>
        </div>
      </section>
      <p className={s.footnote}>
        <a className={s.textLink} href={ANNIE_SHEET} target="_blank" rel="noopener noreferrer">ANNIE&apos;S SHEET <ArrowUpRight size={10} /></a>
      </p>
    </div>
  );

  /* ───────── 4 · ANALYZE ───────── */
  const result = analyzeDeal(deal, maxArv);
  const checks = checkCriteria(deal, criteria, result);
  const dealVerdict = verdict(checks);
  const passed = checks.filter((c) => c.pass === true).length;
  const field = (label: string, key: keyof DealInput, opts: { manual?: boolean; text?: boolean; hint?: string } = {}) => (
    <label className={r.field}>
      <span>{label}{opts.manual && deal[key] ? <Tag tone="warn">MANUAL</Tag> : null}</span>
      <input inputMode={opts.text ? undefined : "decimal"} value={deal[key] as string} onChange={(e) => setDeal({ ...deal, [key]: e.target.value })} placeholder={opts.hint ?? ""} />
    </label>
  );
  const analyzeScene = (
    <div className={s.column}>
      <header className={s.sceneHead}>
        <span className={s.kicker}>MY DEAL BUSINESS</span>
        <h2 className={s.sceneTitle}>ANALYZE</h2>
        <span className={s.meta}>ZILLOW · NOT CONNECTED TO JARVIS · MLS NOT CONNECTED · COMPS / ARV ARE YOUR NUMBERS</span>
      </header>
      <div className={r.analyze}>
        <div className={r.inputs}>
          <h3 className={r.group}>PROPERTY</h3>
          {field("ADDRESS", "address", { text: true, hint: "123 Main St" })}
          <div className={r.pair}>{field("AREA", "area", { text: true, hint: "City or ZIP" })}
            <label className={r.field}><span>TYPE</span><select className={f.select} value={deal.propertyType} onChange={(e) => setDeal({ ...deal, propertyType: e.target.value as DealInput["propertyType"] })}><option value="">Choose</option>{PROPERTY_TYPES.map((t) => <option key={t}>{t}</option>)}</select></label></div>
          <div className={r.trio}>{field("BEDS", "beds")}{field("BATHS", "baths")}{field("SQFT", "sqft")}</div>
          <div className={r.pair}>{field("YEAR BUILT", "yearBuilt")}{field("DAYS ON MARKET", "daysOnMarket")}</div>
          <h3 className={r.group}>NUMBERS</h3>
          <div className={r.trio}>{field("PURCHASE $", "purchasePrice", { manual: true })}{field("ARV $", "arv", { manual: true })}{field("REHAB $", "rehab", { manual: true })}</div>
          <div className={r.trio}>{field("FINANCING $", "financingCost")}{field("HOLD MONTHS", "holdingMonths")}{field("HOLD $ / MO", "monthlyHolding")}</div>
          <div className={r.pair}>{field("BUY CLOSING %", "buyClosingPercent")}{field("SELL COSTS %", "sellCostPercent")}</div>
        </div>
        <aside className={r.result} aria-live="polite">
          <strong className={`${r.verdict} ${r[`verdict_${dealVerdict.replace(" ", "_")}`] ?? ""}`}>{dealVerdict === "NO CRITERIA" ? "NO CRITERIA" : dealVerdict}</strong>
          <span className={s.meta}>{checks.length ? `CRITERIA ${passed} / ${checks.length}` : "SET YOUR BUY BOX IN CRITERIA"}</span>
          <dl className={r.numbers}>
            <div><dt>MAX OFFER{maxArv != null ? ` · ${maxArv}% RULE` : ""}</dt><dd>{maxArv == null ? "SET %" : money(result.maxOffer)}</dd></div>
            <div><dt>EST. PROFIT</dt><dd className={result.ready && result.profit < 0 ? f.neg : ""}>{result.ready ? money(result.profit) : "—"}</dd></div>
            <div><dt>ROI</dt><dd>{result.ready ? pct(result.roi) : "—"}</dd></div>
            <div><dt>% OF ARV</dt><dd>{pct(result.arvPercent)}</dd></div>
          </dl>
          {!result.ready ? <p className={s.note}>Enter {result.missing.join(", ")}.</p> : null}
          {checks.filter((c) => c.pass !== true).slice(0, 6).map((c) => <p key={c.label} className={c.pass === false ? r.fail : r.unknown}><b>{c.label}</b> {c.detail}</p>)}
          <div className={r.approve}>
            <button type="button" className={s.engage} onClick={() => {
              if (!deal.address.trim()) { setNotice("Enter an address first."); return; }
              saveDeals([{ ...deal, id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, stage: "NEW", savedAt: new Date().toISOString() }, ...deals]);
              setDeal(EMPTY_DEAL); setNotice("Added to your pipeline.");
            }}><Plus size={12} /> ADD TO PIPELINE</button>
            <button type="button" className={s.textLink} onClick={() => setDeal(EMPTY_DEAL)}>CLEAR</button>
          </div>
        </aside>
      </div>
    </div>
  );

  /* ───────── 5 · PIPELINE ───────── */
  const pipelineScene = (
    <div className={s.column}>
      <header className={s.sceneHead}>
        <span className={s.kicker}>MY DEAL BUSINESS · SAVED ON THIS DEVICE</span>
        <h2 className={s.sceneTitle}>PIPELINE</h2>
        <span className={s.meta}>{active.length} ACTIVE · {deals.length - active.length} PASSED · REALIZED PROFIT NOT TRACKED</span>
      </header>
      <div className={r.trail} aria-label="Stages">
        {STAGE_TRAIL.map((st) => {
          const n = deals.filter((d) => st.stages.includes(d.stage)).length;
          return <span key={st.label} className={st.stages.length ? "" : r.reserved}><b>{st.stages.length ? n : "·"}</b>{st.label}</span>;
        })}
      </div>
      <div className={s.kinds} role="group" aria-label="Sort">
        {(["PROFIT", "ROI", "NEWEST", "STAGE"] as const).map((x) => <button key={x} type="button" aria-pressed={sort === x} onClick={() => setSort(x)}>{x === "PROFIT" ? "BEST PROFIT" : x === "ROI" ? "BEST ROI" : x}</button>)}
      </div>
      <section className={s.block}>
        {ranked.length ? ranked.map((x, i) => (
          <button type="button" key={x.deal.id} className={r.deal} onClick={() => setSheet({ kind: "deal", id: x.deal.id })}>
            <span className={r.rank}>{String(i + 1).padStart(2, "0")}</span>
            <span className={r.leadMain}><strong>{x.deal.address}</strong><small>{x.deal.stage}{x.deal.sourceLeadKey ? " · FROM A LEAD" : ""} · {x.verdict}</small></span>
            <span className={f.accountValue}><b className={x.result.ready && x.result.profit < 0 ? f.neg : ""}>{x.result.ready ? money(x.result.profit) : "—"}</b><small>{x.result.ready ? `${pct(x.result.roi)} ROI · EST.` : `needs ${x.result.missing.join(", ")}`}</small></span>
          </button>
        )) : <div className={s.emptyState}><p>No deals yet.</p><small>Run a property through Analyze, or move a lead here from its detail.</small></div>}
      </section>
    </div>
  );

  /* ───────── 6 · CRITERIA ───────── */
  const cField = (label: string, key: keyof DealCriteria, hint = "") => (
    <label className={r.field}><span>{label}</span><input inputMode="decimal" value={criteria[key] as string} placeholder={hint} onChange={(e) => saveCriteria({ ...criteria, [key]: e.target.value })} /></label>
  );
  const criteriaScene = (
    <div className={s.column}>
      <header className={s.sceneHead}>
        <span className={s.kicker}>MY DEAL BUSINESS · BUY BOX</span>
        <h2 className={s.sceneTitle}>CRITERIA</h2>
        <span className={s.meta}>{criteriaSetCount(criteria)} RULES SET · BLANK = NOT CHECKED · <Tag>LOCAL</Tag> SAVED ON THIS DEVICE</span>
      </header>
      <section className={s.block}>
        <h3>TARGET AREAS</h3>
        <label className={s.reviewField}><textarea rows={2} value={criteria.areas} placeholder="Cities, neighborhoods or ZIP codes, separated by commas" onChange={(e) => saveCriteria({ ...criteria, areas: e.target.value })} /></label>
      </section>
      <section className={s.block}>
        <h3>PROPERTY</h3>
        <div className={s.kinds} role="group" aria-label="Property types">
          {PROPERTY_TYPES.map((t) => <button key={t} type="button" aria-pressed={criteria.propertyTypes.includes(t)} onClick={() => saveCriteria({ ...criteria, propertyTypes: criteria.propertyTypes.includes(t) ? criteria.propertyTypes.filter((x) => x !== t) : [...criteria.propertyTypes, t] })}>{t}</button>)}
        </div>
        <div className={r.trio}>{cField("MIN BEDS", "minBeds")}{cField("MIN BATHS", "minBaths")}{cField("MIN SQFT", "minSqft")}</div>
        <div className={r.trio}>{cField("BUILT AFTER", "minYearBuilt")}{cField("MAX DAYS ON MARKET", "maxDaysOnMarket")}{cField("MAX REHAB $", "maxRehab")}</div>
      </section>
      <section className={s.block}>
        <h3>PRICE DISCIPLINE</h3>
        <div className={r.trio}>{cField("MIN PRICE $", "minPrice")}{cField("MAX PRICE $", "maxPrice")}{cField("MAX % OF ARV", "maxArvPercent", "e.g. 70")}</div>
        <div className={r.pair}>{cField("MIN PROFIT $", "minProfit")}{cField("MIN ROI %", "minRoi")}</div>
      </section>
      <section className={s.block}>
        <h3>NOTES</h3>
        <label className={s.reviewField}><textarea rows={2} value={criteria.notes} placeholder="Avoid flood zones, no foundation issues…" onChange={(e) => saveCriteria({ ...criteria, notes: e.target.value })} /></label>
      </section>
      <p className={s.footnote}>DEAL AGENT · NOT BUILT. Planned: score leads against this buy box and use listing/comp data once connected. It will never contact sellers, make offers or sign anything.</p>
    </div>
  );

  if (!data) {
    return <div className={s.loading}>{failed ? "Real estate data is unreachable right now." : "Loading real estate…"}</div>;
  }

  return (
    <>
      <SceneDeck scenes={[
        { id: "overview", label: "OVERVIEW", content: overview },
        { id: "leads", label: "LEADS", content: leadsScene },
        { id: "annie", label: "ANNIE", content: annieScene },
        { id: "analyze", label: "ANALYZE", content: analyzeScene },
        { id: "pipeline", label: "PIPELINE", content: pipelineScene },
        { id: "criteria", label: "CRITERIA", content: criteriaScene },
      ]} />

      {notice ? <div className={s.toast} role="status"><span>{notice}</span></div> : null}

      <JarvisOverlay open={!!selectedLead} title={selectedLead ? ([selectedLead.address, selectedLead.city].filter(Boolean).join(", ") || selectedLead.ownerOrEstate || "LEAD") : "LEAD"} subtitle={selectedLead ? `${leadKind(selectedLead)} · ${LEAD_STATUS_LABEL[leadStatus(selectedLead, events)]}` : ""} onClose={() => setSheet(null)}>
        {selectedLead ? (
          <div className={s.sheet}>
            <div className={r.trailSmall}>
              <span>LEAD GENERATOR</span><ArrowRight size={10} /><span>LEADS</span>
              {leadTrail(selectedLead, events).map((e, i) => <span key={i}><ArrowRight size={10} /> {LEAD_STATUS_LABEL[e.status]} <small>{day(e.at)}</small></span>)}
            </div>
            <section className={s.block}>
              <h3>VETTED = READY FOR ANNIE TO CALL</h3>
              {vettingChecklist(selectedLead).map((item) => <p key={item.label} className={item.done ? r.ok : r.fail}><b>{item.done ? "✓" : "○"} {item.label}</b> {item.detail}</p>)}
            </section>
            {([
              ...(selectedLead.origin === "NIGHTLY" ? [
                ["CONTACT", [["Owner Phone", selectedLead.phone], ["DNC Checked", selectedLead.dncChecked ? "TRUE" : "FALSE"], ["Mailing Address", selectedLead.representativeAddress]]],
                ["VETTING", [["Status", selectedLead.status], ["Notes", selectedLead.notes], ["Comps", selectedLead.comps], ["Days on Market", selectedLead.daysOnMarket], ["Views / Saves", [selectedLead.views, selectedLead.saves].filter(Boolean).join(" / ")], ["Year Built", selectedLead.yearBuilt], ["Tab", selectedLead.tab]]],
                ["ANNIE'S CALLS", [["Contacted", selectedLead.contacted ? "TRUE" : "FALSE"], ["Call Result", selectedLead.callResult], ["Call Notes", selectedLead.callNotes]]],
              ] as Array<[string, Array<[string, string | undefined]>]> : []),
              ["PROPERTY", [["Address", selectedLead.address], ["City", selectedLead.city], ["Area / County", selectedLead.area], ["Price", selectedLead.price], ["Beds", selectedLead.beds], ["Baths", selectedLead.baths], ["Sqft", selectedLead.sqft], ["$/Sqft", selectedLead.pricePerSqft], ["Listing Link", selectedLead.listingLink]]],
              ["NOTICE", [["Lead Type", selectedLead.leadType], ["Sale Date", selectedLead.saleDate], ["Parcel", selectedLead.parcel], ["First Read / Flags", selectedLead.firstRead], ["Vetted?", selectedLead.vetted ? "TRUE" : "FALSE"], ["Repeat?", selectedLead.repeat || "No"]]],
              ["OWNER / ESTATE", [["Owner / Estate", selectedLead.ownerOrEstate], ["Personal Representative", selectedLead.representative], ["Rep. Mailing Address", selectedLead.representativeAddress]]],
              ["SOURCE", [["Source", selectedLead.source || "Gwinnett legal notice"], ["Date Found", selectedLead.dateFound]]],
            ] as Array<[string, Array<[string, string | undefined]>]>).map(([group, rows]) => (
              <section key={group} className={s.block}>
                <h3>{group}</h3>
                {rows.map(([k, v]) => (
                  <div className={r.kv} key={k}><span>{k.toUpperCase()}</span>
                    <b>{v ? (k === "Listing Link" && /^https?:/.test(v) ? <a className={s.textLink} href={v} target="_blank" rel="noopener noreferrer">OPEN <ArrowUpRight size={10} /></a> : v) : "—"}</b></div>
                ))}
              </section>
            ))}
            <section className={s.block}>
              <h3>OUTCOME{leadOutcome(selectedLead, outcomes).outcome ? ` · ${leadOutcome(selectedLead, outcomes).outcome} (${leadOutcome(selectedLead, outcomes).source})` : " · NONE RECORDED"}</h3>
              <div className={s.kinds} role="group" aria-label="Record outcome">
                {LEAD_OUTCOMES.map((o) => <button key={o} type="button" disabled={busy} aria-pressed={leadOutcome(selectedLead, outcomes).outcome === o} onClick={() => void setOutcome(selectedLead.key, o)}>{o}</button>)}
              </div>
              <div className={s.fieldRow}><label>AMOUNT RECEIVED (FOR CLOSED) $<input inputMode="decimal" value={closeAmount} placeholder="optional" onChange={(e) => setCloseAmount(e.target.value)} /></label></div>
            </section>
            <div className={r.actions}>
              <button type="button" className={s.engage} disabled={busy} onClick={() => void setStatus([selectedLead.key], "VETTED")}>{vettingChecklist(selectedLead).every((i) => i.done) ? "MARK VETTED" : `MARK VETTED ANYWAY (${vettingChecklist(selectedLead).filter((i) => !i.done).length} MISSING)`}</button>
              <button type="button" className={s.engage} disabled={busy} onClick={() => void setStatus([selectedLead.key], "READY_FOR_ANNIE")}>READY FOR ANNIE</button>
              <button type="button" className={s.textLink} disabled={busy} onClick={() => moveToPipeline(selectedLead)}>MOVE TO MY PIPELINE</button>
              <button type="button" className={s.textLink} disabled={busy} onClick={() => void setStatus([selectedLead.key], "HELD")}>HOLD</button>
              <button type="button" className={s.textLink} disabled={busy} onClick={() => void setStatus([selectedLead.key], "PASSED")}>PASS</button>
              <button type="button" className={s.textLink} disabled={busy} onClick={() => void setStatus([selectedLead.key], "NEEDS_VETTING")}>RESET</button>
            </div>
            <p className={s.note}>Every decision is recorded with the time. JARVIS never contacts the owner or representative.</p>
          </div>
        ) : null}
      </JarvisOverlay>

      <JarvisOverlay open={!!selectedDeal} title={selectedDeal?.deal.address ?? "DEAL"} subtitle={selectedDeal ? `${selectedDeal.deal.stage} · ${selectedDeal.verdict} · estimated, not realized` : ""} onClose={() => setSheet(null)}>
        {selectedDeal ? (
          <div className={s.sheet}>
            <dl className={r.numbers}>
              <div><dt>EST. PROFIT</dt><dd>{selectedDeal.result.ready ? money(selectedDeal.result.profit) : "—"}</dd></div>
              <div><dt>ROI</dt><dd>{pct(selectedDeal.result.roi)}</dd></div>
              <div><dt>MAX OFFER</dt><dd>{money(selectedDeal.result.maxOffer)}</dd></div>
              <div><dt>CASH IN</dt><dd>{selectedDeal.result.ready ? money(selectedDeal.result.cashInvested) : "—"}</dd></div>
            </dl>
            <div className={r.kv}><span>PURCHASE · ARV · REHAB</span><b>{money(num(selectedDeal.deal.purchasePrice))} · {money(num(selectedDeal.deal.arv))} · {money(num(selectedDeal.deal.rehab))} <Tag tone="warn">MANUAL</Tag></b></div>
            {checkCriteria(selectedDeal.deal, criteria, selectedDeal.result).map((c) => <p key={c.label} className={c.pass === true ? r.ok : c.pass === false ? r.fail : r.unknown}><b>{c.label}</b> {c.detail}</p>)}
            <div className={s.fieldRow}>
              <label>STAGE<select className={f.select} value={selectedDeal.deal.stage} onChange={(e) => saveDeals(deals.map((d) => (d.id === selectedDeal.deal.id ? { ...d, stage: e.target.value as DealStage } : d)))}>{DEAL_STAGES.map((st) => <option key={st}>{st}</option>)}</select></label>
            </div>
            <label className={s.reviewField}>NOTES<textarea rows={2} value={selectedDeal.deal.notes ?? ""} onChange={(e) => saveDeals(deals.map((d) => (d.id === selectedDeal.deal.id ? { ...d, notes: e.target.value } : d)))} /></label>
            {selectedDeal.deal.sourceLeadKey ? <p className={s.note}>Source lead: {selectedDeal.deal.sourceLeadKey}</p> : null}
            <div className={r.actions}>
              <button type="button" className={s.textLink} onClick={() => { setDeal({ ...EMPTY_DEAL, ...selectedDeal.deal }); setSheet(null); setNotice("Loaded into Analyze."); }}>EDIT IN ANALYZE</button>
              <button type="button" className={s.textLink} onClick={() => { saveDeals(deals.filter((d) => d.id !== selectedDeal.deal.id)); setSheet(null); }}><Trash2 size={11} /> DELETE</button>
            </div>
          </div>
        ) : null}
      </JarvisOverlay>
    </>
  );
}
