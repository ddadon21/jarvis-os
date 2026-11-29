"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowRight, Plus, X } from "lucide-react";
import type { FinanceRuntimeState } from "../lib/jarvis-runtime";
import { FINANCE_STAGES } from "../lib/finance-snapshot";
import { CAPITAL_STAGE_DETAILS } from "../lib/finance-roadmap";
import { EMPTY_PAYOUT_PLAN, PLAN_FIELDS, payoutMath, type PayoutPlan } from "../lib/finance-math";
import {
  ACCOUNT_GROUPS, CREDIT_SCORE, DEFAULT_FINANCE_GOALS, FINANCE_GOALS_KEY, PRIORITY_ORDER,
  accountTruth, accountViews, activeGoal, creditUtilization, financeOverview, financePlan, goalProgress, oldestBalanceDate, parseGoals, sourceTruth,
  type AccountView, type FinanceGoal, type Scope, type Truth,
} from "../lib/finance-model";
import { getSupabaseBrowserClient } from "../lib/supabase-browser";
import { CREDIT_REPORT, CREDIT_STALE_DAYS, SCORE_BANDS, creditReportAgeDays, scoreBand } from "../lib/finance-credit";
import SceneDeck from "./scene-deck";
import JarvisOverlay from "./jarvis-overlay";
import AskJarvis from "./ask-jarvis";
import { useLifetimeEarned } from "./lifetime-earned";
import { everyVisible } from "./visible-interval";
import s from "./life-mode.module.css";
import f from "./finance-mode.module.css";

const PLAN_KEY = "jarvis-finance-payout-plan-v1";
const ALLOCATIONS: Record<(typeof PLAN_FIELDS)[number], string> = { tax: "TAX RESERVE", bills: "BILLS + MINIMUMS", reserve: "CASH RESERVE", debt: "EXTRA DEBT PAYMENT", business: "BUSINESS CAPITAL" };
/** Accounts Dwight has that are not in the connected set yet (kept from the previous Finance page). */
const NOT_IN_SET = ["Roth IRA"];
const usd = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? "—" : v.toLocaleString("en-US", { style: "currency", currency: "USD" }));
const shortDate = (v?: string | null) => {
  if (!v) return "";
  const t = Date.parse(v.length === 10 ? v + "T12:00:00" : v);
  return Number.isFinite(t) ? new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "";
};
const pct = (r: number | null) => (r == null ? "—" : `${(r * 100).toFixed(r < 0.1 ? 1 : 0)}%`);

type HistoryPoint = { at: number; value: number };
type Sheet = { kind: "why" } | { kind: "calc" } | { kind: "account"; key: string } | { kind: "goal"; id: string | null } | null;

function TruthTag({ truth }: { truth: Truth }) {
  return <span className={`${f.truth} ${f[`truth_${truth.kind}`]}`} title={truth.detail}><i />{truth.label}</span>;
}

/**
 * FINANCE mode: Dwight's personal capital command center inside the JARVIS room.
 * Six scenes: Overview, Accounts, Cash Flow, Credit + Debt, Goals, Plan.
 * Reads the stored finance state; never invents balances, never moves money.
 */
export default function FinanceMode() {
  const [state, setState] = useState<FinanceRuntimeState | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [goals, setGoals] = useState<FinanceGoal[]>(DEFAULT_FINANCE_GOALS);
  const [scope, setScope] = useState<Scope>("ALL");
  const [sheet, setSheet] = useState<Sheet>(null);
  const [history, setHistory] = useState<HistoryPoint[] | null>(null);
  const [range, setRange] = useState<"1M" | "3M" | "6M" | "1Y" | "ALL">("3M");
  const [payouts30, setPayouts30] = useState<{ total: number; count: number } | null>(null);
  const [plan, setPlan] = useState<PayoutPlan>(EMPTY_PAYOUT_PLAN);
  const [draft, setDraft] = useState<FinanceGoal | null>(null);
  const { earned } = useLifetimeEarned();

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/finance/state", { cache: "no-store" });
      const body = (await response.json()) as { state?: FinanceRuntimeState };
      if (!response.ok || !body.state) throw new Error("unavailable");
      setState(body.state);
      setLoadFailed(false);
    } catch {
      setLoadFailed(true);
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = everyVisible(load, 60_000);
    try { setGoals(parseGoals(window.localStorage.getItem(FINANCE_GOALS_KEY))); } catch { /* defaults */ }
    try {
      const raw = window.localStorage.getItem(PLAN_KEY);
      if (raw) setPlan({ ...EMPTY_PAYOUT_PLAN, ...(JSON.parse(raw) as Partial<PayoutPlan>) });
    } catch { /* empty plan */ }
    fetch("/api/trading/payouts?range=30D", { cache: "no-store" })
      .then((r) => r.json())
      .then((b: { summary?: { connected?: boolean; totalAmount?: number; count?: number } }) => {
        if (b.summary?.connected) setPayouts30({ total: b.summary.totalAmount ?? 0, count: b.summary.count ?? 0 });
      })
      .catch(() => undefined);
    // Net-worth history: only real stored snapshots (signed-in JARVIS Cloud). Nothing is back-filled.
    (async () => {
      try {
        const supabase = getSupabaseBrowserClient();
        const query = supabase.from("finance_state_history").select("as_of, created_at, personal_net_worth").order("as_of", { ascending: true }).limit(500);
        const timeout = new Promise<{ data: null; error: Error }>((resolve) => window.setTimeout(() => resolve({ data: null, error: new Error("timeout") }), 8000));
        const { data, error } = await Promise.race([query, timeout]);
        if (error || !data) { setHistory([]); return; }
        setHistory(data
          .map((row: { as_of?: string | null; created_at?: string | null; personal_net_worth?: number | null }) => ({ at: Date.parse(row.as_of || row.created_at || ""), value: Number(row.personal_net_worth) }))
          .filter((p) => Number.isFinite(p.at) && Number.isFinite(p.value)));
      } catch { setHistory([]); }
    })();
    return () => window.clearInterval(timer);
  }, [load]);

  const saveGoals = (next: FinanceGoal[]) => {
    setGoals(next);
    try { window.localStorage.setItem(FINANCE_GOALS_KEY, JSON.stringify(next)); } catch { /* kept in memory */ }
  };
  const savePlan = (next: PayoutPlan) => {
    setPlan(next);
    try { window.localStorage.setItem(PLAN_KEY, JSON.stringify(next)); window.dispatchEvent(new CustomEvent("jarvis-obsidian-sync-now")); } catch { /* kept in memory */ }
  };

  const now = Date.now();
  const truth = state ? sourceTruth(state, now) : null;
  const views = useMemo(() => (state ? accountViews(state) : []), [state]);
  const overview = useMemo(() => (state ? financeOverview(state, "ALL") : null), [state]);
  const scoped = useMemo(() => (state ? financeOverview(state, scope) : null), [state, scope]);
  const util = useMemo(() => creditUtilization(views), [views]);
  const goal = activeGoal(goals);
  const goalP = goal && overview ? goalProgress(goal, overview.personalNetWorth) : null;
  const decision = useMemo(() => (state ? financePlan(state, goals) : null), [state, goals]);
  const oldest = state ? oldestBalanceDate(state.accounts) : null;

  const trend = useMemo(() => {
    if (!history) return null;
    const spans = { "1M": 30, "3M": 91, "6M": 183, "1Y": 365, ALL: Infinity } as const;
    const from = now - spans[range] * 86_400_000;
    return history.filter((p) => p.at >= from);
  }, [history, range, now]);

  if (!state || !overview || !scoped || !truth || !decision) {
    return <div className={s.loading}>{loadFailed ? "Finance state is unreachable right now. Nothing is shown rather than old numbers." : "Loading your finances…"}</div>;
  }

  const debts = views.filter((a) => (a.type === "credit" || a.type === "loan"));
  const ownDebts = debts.filter((a) => a.ownership !== "AUTHORIZED_USER");
  const auDebts = debts.filter((a) => a.ownership === "AUTHORIZED_USER");
  const freshness = `Updated ${shortDate(state.asOf)}${oldest && truth.kind !== "LIVE" ? ` · oldest balance ${shortDate(oldest)}` : ""}`;
  const projection = payoutMath(plan, overview.personalDebt);
  const selectedAccount = sheet?.kind === "account" ? views.find((a) => a.key === sheet.key) ?? null : null;

  const accountRow = (a: AccountView) => (
    <button type="button" key={a.key} className={`${f.account} ${a.overdue ? f.accountAlert : ""}`} onClick={() => setSheet({ kind: "account", key: a.key })}>
      <span className={f.accountId}>
        <small>{a.institution.toUpperCase()}{a.last4 ? ` ···· ${a.last4}` : ""}{a.ownership === "AUTHORIZED_USER" ? " · AUTHORIZED USER" : ""}{a.status ? ` · ${a.status}` : ""}</small>
        <strong>{a.name}</strong>
      </span>
      <span className={f.accountValue}>
        <b>{a.type === "credit" || a.type === "loan" ? usd(Math.max(0, a.current)) : usd(a.current)}</b>
        {a.limit ? <small>of {usd(a.limit)} · {pct(a.utilization)}</small> : a.available != null && a.type === "depository" ? <small>{usd(a.available)} available</small> : null}
      </span>
      <TruthTag truth={accountTruth(a, state)} />
      {a.utilization != null ? <span className={`${s.bar} ${f.rowBar}`}><i style={{ width: `${Math.min(100, a.utilization * 100)}%` }} /></span> : null}
    </button>
  );

  /* ───────── 1 · OVERVIEW ───────── */
  const overviewScene = (
    <div className={f.overview}>
      <header className={f.heroHead}>
        <span className={s.kicker}>FINANCE · NET WORTH</span>
        <TruthTag truth={truth} />
      </header>
      <div className={f.hero}>
        <strong className={overview.personalNetWorth < 0 ? f.neg : ""}>{usd(overview.personalNetWorth)}</strong>
        {goal && goalP?.target != null ? (
          <div className={f.goalTrack}>
            <div className={f.track}><i style={{ width: `${(goalP.ratio ?? 0) * 100}%` }} /><b style={{ left: `${(goalP.ratio ?? 0) * 100}%` }} /></div>
            <div className={f.trackLegend}>
              <span>{usd(Math.max(0, overview.personalNetWorth))} / {usd(goalP.target)}</span>
              <span>{goalP.reached ? "MILESTONE REACHED" : `${usd(goalP.remaining)} TO GO`}</span>
            </div>
          </div>
        ) : null}
        <small className={f.fresh}>{freshness}</small>
        {CREDIT_REPORT.unitemized.length ? <small className={f.fresh}>Not included yet: {CREDIT_REPORT.unitemized.map((u) => u.name).join(", ")} (balance unknown)</small> : null}
      </div>

      <dl className={f.secondary}>
        <div><dt>CASH</dt><dd>{usd(overview.liquidity)}</dd><small>{overview.availableCash != null ? `${usd(overview.availableCash)} available` : "bank balances"}</small></div>
        <div><dt>DEBT</dt><dd>{usd(overview.personalDebt)}</dd><small>yours · AU excluded</small></div>
        <div><dt>30D NET FLOW</dt><dd className={f.muted}>NOT TRACKED</dd><small>transactions not connected</small></div>
        <div><dt>CREDIT</dt><dd className={f.neg}>{CREDIT_SCORE.label}</dd><small>{scoreBand(CREDIT_REPORT.score).label.toLowerCase()} · {CREDIT_REPORT.utilizationPct}% used</small></div>
      </dl>

      <section className={f.trend} aria-label="Net worth trend">
        <div className={f.trendHead}>
          <span className={s.kicker}>NET WORTH TREND</span>
          <div className={s.kinds}>{(["1M", "3M", "6M", "1Y", "ALL"] as const).map((r) => <button key={r} type="button" aria-pressed={range === r} onClick={() => setRange(r)}>{r}</button>)}</div>
        </div>
        {trend && trend.length >= 2 ? <Spark points={trend} /> : <p className={s.note}>{history == null ? "Loading history…" : "Not enough recorded snapshots yet. The trend builds from real saved snapshots only; nothing is back-filled."}</p>}
      </section>

      <section className={f.nextMove}>
        <span className={s.kicker}>NEXT MOVE</span>
        <strong>{decision.primary.title}</strong>
        <div className={f.moveLinks}>
          <button type="button" className={s.textLink} onClick={() => setSheet({ kind: "why" })}>WHY THIS <ArrowRight size={11} /></button>
          <button type="button" className={s.textLink} onClick={() => setSheet({ kind: "calc" })}>HOW NET WORTH IS CALCULATED <ArrowRight size={11} /></button>
        </div>
      </section>

      <div className={s.command}><AskJarvis domain="FINANCE" placeholder="Ask about your money…" /></div>
    </div>
  );

  /* ───────── 2 · ACCOUNTS ───────── */
  const accountsScene = (
    <div className={s.column}>
      <header className={s.sceneHead}>
        <span className={s.kicker}>FINANCE</span>
        <h2 className={s.sceneTitle}>ACCOUNTS</h2>
        <span className={s.meta}>{state.accounts.length} ACCOUNTS · {freshness.toUpperCase()}</span>
      </header>
      <div className={s.kinds} role="group" aria-label="Scope">
        {(["ALL", "PERSONAL", "BUSINESS"] as const).map((v) => <button key={v} type="button" aria-pressed={scope === v} onClick={() => setScope(v)}>{v}</button>)}
      </div>
      <p className={s.note}>
        {scope === "ALL" ? "Totals include personal and business accounts." : scope === "BUSINESS" ? "Business accounts only." : "Personal accounts only (authorized-user cards shown, never counted as your debt)."}
        {" "}Cash {usd(scoped.liquidity)} · debt {usd(scoped.personalDebt)} · investments {usd(scoped.investmentValue)}.
      </p>
      {ACCOUNT_GROUPS.map((g) => {
        const list = views.filter((a) => a.group === g.id && scoped.accounts.some((x) => x.key === a.key));
        if (!list.length) return null;
        return (
          <section className={s.block} key={g.id}>
            <h3>{g.label}</h3>
            {list.map(accountRow)}
          </section>
        );
      })}
      <p className={s.footnote}>Not in the connected set yet: {NOT_IN_SET.join(", ")}. Full card and account numbers are never stored, only the last four.</p>
    </div>
  );

  /* ───────── 3 · CASH FLOW ───────── */
  const cashScene = (
    <div className={s.column}>
      <header className={s.sceneHead}>
        <span className={s.kicker}>FINANCE · THIS MONTH</span>
        <h2 className={s.sceneTitle}>CASH FLOW</h2>
      </header>
      <dl className={s.telemetry}>
        <div><dt>IN</dt><dd className={f.muted}>NOT TRACKED</dd></div>
        <div><dt>OUT</dt><dd className={f.muted}>NOT TRACKED</dd></div>
        <div><dt>NET</dt><dd className={f.muted}>NOT TRACKED</dd></div>
        <div><dt>FREE CASH</dt><dd className={f.muted}>NOT TRACKED</dd></div>
      </dl>
      <p className={s.note}>Income, required and discretionary spending need bank transactions, which aren&apos;t connected ({state.transactionHistory.toLowerCase()}). Transfers between your own accounts will never count as income.</p>

      <section className={s.block}>
        <h3>RECORDED INFLOWS</h3>
        <div className={s.lineRow}><span className={s.meta}>30D</span><strong>Trading payouts (payout ledger)</strong><span>{payouts30 ? `${usd(payouts30.total)} · ${payouts30.count}` : "—"}</span></div>
        <div className={s.lineRow}><span className={s.meta}>ALL TIME</span><strong>Lifetime earned · not cash</strong><span>{earned?.exact ?? "—"}</span></div>
        <p className={s.note}>Earned is money produced over time, not money you hold now. Payouts count as cash only after they land in a bank account.</p>
      </section>

      <details className={s.details}>
        <summary>ASSIGN A PAYOUT WHEN IT LANDS</summary>
        <div className={s.sheet}>
          <div className={s.fieldRow}>
            <label className={s.grow}>PAYOUT RECEIVED<input inputMode="decimal" value={plan.payout} onChange={(e) => savePlan({ ...plan, payout: e.target.value })} placeholder="0.00" /></label>
          </div>
          <div className={s.fieldRow}>
            {PLAN_FIELDS.map((k) => <label key={k}>{ALLOCATIONS[k]}<input inputMode="decimal" value={plan[k]} onChange={(e) => savePlan({ ...plan, [k]: e.target.value })} placeholder="0.00" /></label>)}
          </div>
          <p className={s.note}>{projection.error && plan.payout.trim() ? projection.error : `Assigned ${usd(projection.assigned)} of ${usd(projection.payout)} · unassigned ${usd(projection.remaining)}${projection.projectedDebt != null && Number(plan.debt) > 0 ? ` · debt after: ${usd(projection.projectedDebt)}` : ""}.`}</p>
          <button type="button" className={s.textLink} onClick={() => savePlan(EMPTY_PAYOUT_PLAN)}>CLEAR</button>
        </div>
      </details>
    </div>
  );

  /* ───────── 4 · CREDIT + DEBT ───────── */
  const creditScene = (
    <div className={s.column}>
      <header className={s.sceneHead}>
        <span className={s.kicker}>FINANCE</span>
        <h2 className={s.sceneTitle}>CREDIT + DEBT</h2>
      </header>
      <section className={s.block}>
        <h3>CREDIT SCORE · {CREDIT_REPORT.model.toUpperCase()} · {CREDIT_REPORT.bureau.toUpperCase()}</h3>
        <div className={f.scoreRow}>
          <strong className={f.score}>{CREDIT_REPORT.score}</strong>
          <span className={f.scoreMeta}>
            <b>{scoreBand(CREDIT_REPORT.score).label}</b>
            <small>Report of {shortDate(CREDIT_REPORT.asOf)}{creditReportAgeDays(CREDIT_REPORT) > CREDIT_STALE_DAYS ? " · STALE, pull a new one" : ""} · {CREDIT_REPORT.source}</small>
          </span>
        </div>
        <div className={f.bands} aria-label="Score bands">
          {SCORE_BANDS.map((band) => (
            <span key={band.label} className={band.label === scoreBand(CREDIT_REPORT.score).label ? f.bandNow : ""} style={{ flex: band.max - band.min }}>
              <i />{band.label}<small>{band.min}–{band.max}</small>
            </span>
          ))}
        </div>
      </section>

      <dl className={s.telemetry}>
        <div><dt>UTILIZATION</dt><dd className={f.neg}>{CREDIT_REPORT.utilizationPct}%</dd></div>
        <div><dt>REPORTED BALANCES</dt><dd>{usd(CREDIT_REPORT.totalBalances)}</dd></div>
        <div><dt>AVAILABLE CREDIT</dt><dd>{usd(CREDIT_REPORT.availableCredit)}</dd></div>
        <div><dt>PAST DUE</dt><dd className={f.neg}>{usd(CREDIT_REPORT.pastDue.reduce((n, p) => n + p.amount, 0))}</dd></div>
      </dl>
      <p className={s.note}>{CREDIT_REPORT.openAccounts} open accounts · oldest {CREDIT_REPORT.oldestAccount} · {CREDIT_REPORT.inquiries} credit checks · {CREDIT_REPORT.collections} collections. Utilization includes the authorized-user card{util ? `; your own cards with a limit: ${pct(util.ratio)}` : ""}.</p>

      <section className={s.block}>
        <h3>CARDS ON THE REPORT</h3>
        {CREDIT_REPORT.cards.map((c) => (
          <div key={c.name} className={f.reportCard}>
            <span className={f.accountId}><small>{c.note.toUpperCase()}</small><strong>{c.name}</strong></span>
            <span className={f.accountValue}><b className={c.balance > c.limit ? f.neg : ""}>{usd(c.balance)}</b><small>of {usd(c.limit)}</small></span>
            <span className={`${s.bar} ${f.rowBar}`}><i style={{ width: `${Math.min(100, (c.balance / c.limit) * 100)}%` }} /></span>
          </div>
        ))}
      </section>

      <section className={s.block}>
        <h3>PAYMENT HISTORY</h3>
        {CREDIT_REPORT.late.map((l) => (
          <div className={s.lineRow} key={l.account}><span className={s.meta}>{/on time/i.test(l.issue) ? "OK" : "LATE"}</span><strong>{l.account}</strong><span className={/on time/i.test(l.issue) ? "" : f.neg}>{l.issue}</span></div>
        ))}
        <p className={s.note}>Past-due amounts are as reported ({CREDIT_REPORT.pastDue.map((p) => `${p.account} ${usd(p.amount)}`).join(", ")}), not necessarily today&apos;s amount to bring them current. Confirm with each issuer before paying.</p>
      </section>

      <section className={s.block}>
        <h3>TOTAL DEBT · {usd(overview.personalDebt)}</h3>
        {ownDebts.length ? ownDebts.map((a) => (
          <button type="button" key={a.key} className={f.debt} onClick={() => setSheet({ kind: "account", key: a.key })}>
            <span className={f.accountId}><small>{a.institution.toUpperCase()}{a.last4 ? ` ···· ${a.last4}` : ""} · {a.type === "loan" ? "LOAN" : "CARD"}{a.status ? ` · ${a.status}` : ""}</small><strong>{a.name}</strong></span>
            <span className={f.debtFacts}>
              <span><small>BAL</small>{usd(Math.max(0, a.current))}</span>
              <span><small>APR</small>{a.liability?.apr ? `${a.liability.apr}%` : "—"}</span>
              <span><small>MIN</small>{a.liability?.minimum ? usd(a.liability.minimum) : "—"}</span>
              <span className={a.overdue ? f.neg : ""}><small>DUE</small>{a.liability?.due ? shortDate(a.liability.due) : "—"}</span>
            </span>
          </button>
        )) : <p className={s.note}>No personal debt accounts on record.</p>}
        <p className={s.note}>“—” means the value isn&apos;t on record. JARVIS never guesses an APR, minimum or due date.</p>
      </section>
      {auDebts.length ? (
        <section className={s.block}>
          <h3>AUTHORIZED USER · NOT YOUR DEBT</h3>
          {auDebts.map(accountRow)}
        </section>
      ) : null}
    </div>
  );

  /* ───────── 5 · GOALS ───────── */
  const goalsScene = (
    <div className={s.column}>
      <header className={s.sceneHead}>
        <span className={s.kicker}>FINANCE · CAPITAL PLAN</span>
        <h2 className={s.sceneTitle}>GOALS</h2>
      </header>
      {PRIORITY_ORDER.map((p) => {
        const list = goals.filter((g) => g.priority === p);
        if (!list.length) return null;
        return (
          <section className={s.block} key={p}>
            <h3>{p}</h3>
            {list.map((g) => {
              const gp = goalProgress(g, overview.personalNetWorth);
              return (
                <button type="button" key={g.id} className={f.goal} onClick={() => { setDraft(g); setSheet({ kind: "goal", id: g.id }); }}>
                  <span className={f.accountId}><small>{g.kind === "NET_WORTH" ? "NET WORTH" : "SAVINGS"}{g.targetDate ? ` · BY ${shortDate(g.targetDate).toUpperCase()}` : ""}</small><strong>{g.kind === "NET_WORTH" && g.target ? `${usd(g.target).replace(".00", "")} ${g.name}` : g.name}</strong></span>
                  <span className={f.accountValue}>
                    <b>{gp.ratio != null ? pct(gp.ratio) : g.target == null ? "SET TARGET" : "NOT FUNDED"}</b>
                    <small>{gp.target != null ? `${usd(gp.current)} / ${usd(gp.target)}` : g.requirements || "Target not set"}</small>
                  </span>
                  {gp.ratio != null ? <span className={`${s.bar} ${f.rowBar}`}><i style={{ width: `${gp.ratio * 100}%` }} /></span> : null}
                </button>
              );
            })}
          </section>
        );
      })}
      <section className={s.block}>
        <h3>AVAILABLE TO ALLOCATE</h3>
        <p className={s.note}>Not tracked. JARVIS suggests a split across goals only once income and spending are connected; it never moves money.</p>
      </section>
      <div className={s.actionsCenter}>
        <button type="button" className={s.engage} onClick={() => { setDraft({ id: `goal-${Date.now()}`, name: "", kind: "SAVINGS", target: null, funded: null, targetDate: "", priority: "LATER", why: "", funding: "", requirements: "" }); setSheet({ kind: "goal", id: null }); }}><Plus size={13} /> ADD GOAL</button>
      </div>
    </div>
  );

  /* ───────── 6 · PLAN ───────── */
  const planScene = (
    <div className={s.column}>
      <header className={s.sceneHead}>
        <span className={s.kicker}>FINANCE · DECISION</span>
        <h2 className={s.sceneTitle}>PLAN</h2>
      </header>
      <section className={f.move}>
        <span className={s.kicker}>PRIMARY MOVE</span>
        <strong>{decision.primary.title}</strong>
        <p><b>WHY</b>{decision.primary.why}</p>
        <p><b>ACTION</b>{decision.primary.action}</p>
        {decision.primary.effect ? <p><b>EFFECT</b>{decision.primary.effect}</p> : null}
      </section>
      {decision.secondary ? (
        <section className={`${f.move} ${f.moveSecondary}`}>
          <span className={s.kicker}>AFTER THAT</span>
          <strong>{decision.secondary.title}</strong>
          <p><b>WHY</b>{decision.secondary.why}</p>
          <p><b>ACTION</b>{decision.secondary.action}</p>
        </section>
      ) : null}
      <details className={s.details}>
        <summary>WHY THIS? · THE FACTS</summary>
        <ul className={f.evidence}>{decision.evidence.map((e) => <li key={e}>{e}</li>)}</ul>
      </details>
      <details className={s.details}>
        <summary>FINANCIAL ROADMAP · NOW {state.currentStage}</summary>
        <ol className={f.roadmap}>
          {FINANCE_STAGES.map((stage) => (
            <li key={stage} className={stage === state.currentStage ? f.stageNow : ""}>
              <b>{stage}</b>
              <span>{CAPITAL_STAGE_DETAILS[stage].objective}</span>
              <small>GATE · {CAPITAL_STAGE_DETAILS[stage].gate}</small>
            </li>
          ))}
        </ol>
      </details>
      <p className={s.footnote}>JARVIS analyzes, ranks and explains. It never transfers cash, pays cards or buys anything on its own.</p>
    </div>
  );

  return (
    <>
      <SceneDeck
        scenes={[
          { id: "overview", label: "OVERVIEW", content: overviewScene },
          { id: "accounts", label: "ACCOUNTS", content: accountsScene },
          { id: "cash", label: "CASH FLOW", content: cashScene },
          { id: "credit", label: "CREDIT + DEBT", content: creditScene },
          { id: "goals", label: "GOALS", content: goalsScene },
          { id: "plan", label: "PLAN", content: planScene },
        ]}
      />

      <JarvisOverlay open={sheet?.kind === "why"} title="WHY THIS MOVE" subtitle="Every recommendation traces back to these values" onClose={() => setSheet(null)}>
        <div className={s.sheet}>
          <strong className={f.sheetTitle}>{decision.primary.title}</strong>
          <p className={s.note}>{decision.primary.why}</p>
          <p className={s.note}><b>ACTION · </b>{decision.primary.action}</p>
          <ul className={f.evidence}>{decision.evidence.map((e) => <li key={e}>{e}</li>)}</ul>
        </div>
      </JarvisOverlay>

      <JarvisOverlay open={sheet?.kind === "calc"} title="NET WORTH" subtitle="How the number is built" onClose={() => setSheet(null)}>
        <div className={s.sheet}>
          <div className={s.lineRow}><span className={s.meta}>+</span><strong>Bank balances (checking + savings, personal and business)</strong><span>{usd(overview.liquidity)}</span></div>
          <div className={s.lineRow}><span className={s.meta}>+</span><strong>Investments</strong><span>{usd(overview.investmentValue)}</span></div>
          <div className={s.lineRow}><span className={s.meta}>−</span><strong>Your debt (cards and loans in your name)</strong><span>{usd(overview.personalDebt)}</span></div>
          <div className={s.lineRow}><span className={s.meta}>=</span><strong>Net worth</strong><span>{usd(overview.personalNetWorth)}</span></div>
          <p className={s.note}>Not counted: credit limits, the {usd(overview.authorizedUserBalance)} authorized-user balance that isn&apos;t legally yours, expected income, unreceived payouts, and business value. Business cash is included and shown separately in Accounts ({usd(overview.businessCash)}).</p>
          <p className={s.note}>Source: {truth.detail}. {freshness}.</p>
        </div>
      </JarvisOverlay>

      <JarvisOverlay open={sheet?.kind === "account" && !!selectedAccount} title={selectedAccount?.name ?? "ACCOUNT"} subtitle={selectedAccount ? `${selectedAccount.institution} · ${selectedAccount.ownership.replace("_", " ")} · ${selectedAccount.role}` : ""} onClose={() => setSheet(null)}>
        {selectedAccount ? (
          <div className={s.sheet}>
            {([
              ["CURRENT BALANCE", usd(selectedAccount.current)],
              ["AVAILABLE", selectedAccount.available != null ? usd(selectedAccount.available) : null],
              ["CREDIT LIMIT", selectedAccount.limit ? usd(selectedAccount.limit) : null],
              ["UTILIZATION", selectedAccount.utilization != null ? pct(selectedAccount.utilization) : null],
              ["APR", selectedAccount.liability?.apr ? `${selectedAccount.liability.apr}%` : null],
              ["MINIMUM PAYMENT", selectedAccount.liability?.minimum ? usd(selectedAccount.liability.minimum) : null],
              ["DUE DATE", selectedAccount.liability?.due ? `${shortDate(selectedAccount.liability.due)}${selectedAccount.overdue ? " · PAST DUE ON RECORD" : ""}` : null],
              ["STATEMENT DATE", selectedAccount.liability?.statementDate ? shortDate(selectedAccount.liability.statementDate) : null],
              ["LAST PAYMENT", selectedAccount.liability?.lastPaymentDate ? shortDate(selectedAccount.liability.lastPaymentDate) : null],
              ["STATUS", selectedAccount.status ?? null],
              ["LAST FOUR", selectedAccount.last4 ? `···· ${selectedAccount.last4}` : null],
              ["NOTE", selectedAccount.note ?? null],
              ["SOURCE", accountTruth(selectedAccount, state).detail],
              ["TYPE", `${selectedAccount.type}${selectedAccount.subtype ? ` · ${selectedAccount.subtype}` : ""}`],
              ["BALANCE AS OF", shortDate(selectedAccount.balanceAsOf || selectedAccount.balanceUpdatedAt) || null],
            ] as Array<[string, string | null]>).filter(([, v]) => v).map(([k, v]) => (
              <div className={s.lineRow} key={k}><span className={s.meta}>{k}</span><strong /><span>{v}</span></div>
            ))}
            <p className={s.note}>Only fields on record are shown.</p>
          </div>
        ) : null}
      </JarvisOverlay>

      <JarvisOverlay open={sheet?.kind === "goal" && !!draft} title={sheet?.kind === "goal" && sheet.id ? "EDIT GOAL" : "NEW GOAL"} subtitle="Your numbers. JARVIS never fills them in for you." onClose={() => { setSheet(null); setDraft(null); }}>
        {draft ? (
          <form className={s.sheet} onSubmit={(e) => {
            e.preventDefault();
            if (!draft.name.trim()) return;
            const clean = { ...draft, name: draft.name.trim().toUpperCase() };
            // One ACTIVE goal at a time: activating this one moves the previous active goal to NEXT.
            const others = goals.filter((g) => g.id !== clean.id).map((g) => (clean.priority === "ACTIVE" && g.priority === "ACTIVE" ? { ...g, priority: "NEXT" as const } : g));
            const exists = goals.some((g) => g.id === clean.id);
            saveGoals(exists ? goals.map((g) => (g.id === clean.id ? clean : others.find((o) => o.id === g.id) ?? g)) : [...others, clean]);
            setSheet(null); setDraft(null);
          }}>
            <label className={s.reviewField}>NAME<input value={draft.name} maxLength={60} required onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></label>
            <div className={s.fieldRow}>
              <label>TRACKS
                <select className={f.select} value={draft.kind} onChange={(e) => setDraft({ ...draft, kind: e.target.value === "NET_WORTH" ? "NET_WORTH" : "SAVINGS" })}>
                  <option value="NET_WORTH">Net worth</option><option value="SAVINGS">Money set aside</option>
                </select>
              </label>
              <label>PRIORITY
                <select className={f.select} value={draft.priority} onChange={(e) => setDraft({ ...draft, priority: e.target.value as FinanceGoal["priority"] })}>
                  {PRIORITY_ORDER.map((p) => <option key={p} value={p}>{p}</option>)}
                </select>
              </label>
            </div>
            <div className={s.fieldRow}>
              <label>TARGET $<input inputMode="decimal" value={draft.target ?? ""} onChange={(e) => { const v = e.target.value.trim(); setDraft({ ...draft, target: v === "" ? null : Number(v) || 0 }); }} /></label>
              {draft.kind === "SAVINGS" ? <label>SET ASIDE SO FAR $<input inputMode="decimal" value={draft.funded ?? ""} onChange={(e) => { const v = e.target.value.trim(); setDraft({ ...draft, funded: v === "" ? null : Number(v) || 0 }); }} /></label> : null}
              <label>TARGET DATE<input type="date" value={draft.targetDate} onChange={(e) => setDraft({ ...draft, targetDate: e.target.value })} /></label>
            </div>
            <label className={s.reviewField}>WHY<textarea rows={2} maxLength={400} value={draft.why} onChange={(e) => setDraft({ ...draft, why: e.target.value })} /></label>
            <label className={s.reviewField}>FUNDED FROM<input maxLength={160} value={draft.funding} onChange={(e) => setDraft({ ...draft, funding: e.target.value })} /></label>
            <label className={s.reviewField}>REQUIREMENTS / ASSUMPTIONS<textarea rows={2} maxLength={600} value={draft.requirements} onChange={(e) => setDraft({ ...draft, requirements: e.target.value })} /></label>
            <div className={s.fieldRow}>
              <button type="submit" className={s.engage}>SAVE GOAL</button>
              {sheet?.kind === "goal" && sheet.id ? <button type="button" className={s.textLink} onClick={() => { saveGoals(goals.filter((g) => g.id !== draft.id)); setSheet(null); setDraft(null); }}><X size={11} /> REMOVE</button> : null}
            </div>
          </form>
        ) : null}
      </JarvisOverlay>
    </>
  );
}

/** Small net-worth line from real saved snapshots only. */
function Spark({ points }: { points: HistoryPoint[] }) {
  const W = 600, H = 90;
  const xs = points.map((p) => p.at), ys = points.map((p) => p.value);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys, 0), y1 = Math.max(...ys, 1);
  const x = (t: number) => (x1 === x0 ? W : ((t - x0) / (x1 - x0)) * W);
  const y = (v: number) => H - 6 - ((v - y0) / (y1 - y0 || 1)) * (H - 12);
  const d = points.map((p, i) => `${i ? "L" : "M"}${x(p.at).toFixed(1)},${y(p.value).toFixed(1)}`).join(" ");
  const last = points[points.length - 1];
  return (
    <svg className={f.spark} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={`Net worth from ${new Date(x0).toLocaleDateString()} to ${new Date(x1).toLocaleDateString()}, latest ${last.value.toFixed(2)}`}>
      <line x1="0" x2={W} y1={y(0)} y2={y(0)} className={f.sparkZero} />
      <path d={d} className={f.sparkLine} />
      <circle cx={x(last.at)} cy={y(last.value)} r="3" className={f.sparkDot} />
    </svg>
  );
}
