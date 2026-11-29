/**
 * FINANCE DOMAIN LOGIC — pure functions, no UI.
 *
 * Turns the stored finance state (lib/finance-live.ts → /api/finance/state) into what the
 * Finance mode shows: net worth, cash, debt, account groups, credit utilization, goals and
 * one recommended next move with the facts behind it. Every value carries a truth state so a
 * stale manual snapshot never looks like a live balance. Nothing here moves money.
 */
import type { FinanceAccountState, FinanceLiabilityState, FinanceRuntimeState } from "./jarvis-runtime";
import { cents, financeTotals } from "./finance-math";
import { CREDIT_REPORT } from "./finance-credit";

/* ───────── Truth layer ───────── */

export type TruthKind = "LIVE" | "STALE" | "MANUAL" | "CALCULATED" | "NOT_CONNECTED" | "NOT_TRACKED";
export type Truth = { kind: TruthKind; label: string; detail: string };

const DAY = 86_400_000;
/** Direct provider data older than this is shown as stale. */
export const LIVE_MAX_AGE_MS = 36 * 60 * 60 * 1000;

/** Manual entries (screenshots) count as current for a week; Plaid pulls for 36 hours. */
export const MANUAL_MAX_AGE_MS = 7 * DAY;

export function accountTruth(account: FinanceAccountState, state: FinanceRuntimeState, now = Date.now()): Truth {
  const source = account.dataSource ?? (state.mode === "DIRECT" ? "PLAID" : "SNAPSHOT");
  const at = Date.parse(account.balanceAsOf || account.balanceUpdatedAt || (source === "PLAID" ? state.asOf : "") || "");
  const age = Number.isFinite(at) ? now - at : Infinity;
  const day = Number.isFinite(at) ? new Date(at).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "";
  if (source === "PLAID") return age <= LIVE_MAX_AGE_MS ? { kind: "LIVE", label: "PLAID", detail: `Plaid balance (via ChatGPT) ${day}` } : { kind: "STALE", label: "STALE", detail: `Last Plaid pull ${day}` };
  if (source === "REPORT") return age <= 35 * DAY ? { kind: "MANUAL", label: `REPORT · ${day.toUpperCase()}`, detail: `From your credit report ${day}` } : { kind: "STALE", label: "STALE", detail: `Credit report from ${day}; pull a new one` };
  if (source === "MANUAL") return age <= MANUAL_MAX_AGE_MS ? { kind: "MANUAL", label: `MANUAL · ${day.toUpperCase()}`, detail: `Entered from your screenshot ${day}` } : { kind: "STALE", label: "STALE", detail: `Manual entry from ${day}; send a new screenshot` };
  return { kind: "STALE", label: "OLD SNAPSHOT", detail: `Old snapshot (${state.source}); not refreshed` };
}

/** Overall trust in the numbers: CURRENT only when every account is fresh (Plaid or a recent manual entry). */
export function sourceTruth(state: FinanceRuntimeState, now = Date.now()): Truth {
  const truths = state.accounts.map((a) => accountTruth(a, state, now));
  const stale = truths.filter((t) => t.kind === "STALE").length;
  if (!truths.length) return { kind: "NOT_CONNECTED", label: "NO ACCOUNTS", detail: "No accounts on record" };
  if (!stale) {
    const allPlaid = truths.every((t) => t.kind === "LIVE");
    return { kind: "LIVE", label: allPlaid ? "LIVE" : "CURRENT", detail: allPlaid ? "All accounts pulled from Plaid" : "Plaid pulls plus your recent manual entries" };
  }
  if (stale === truths.length) return { kind: "MANUAL", label: "SNAPSHOT", detail: `Old snapshot (${state.source}), not a live bank connection` };
  return { kind: "STALE", label: "PARTLY STALE", detail: `${stale} of ${truths.length} accounts are on old numbers` };
}

/** Accounts whose numbers can't be trusted yet. */
export function staleAccounts(state: FinanceRuntimeState, now = Date.now()) {
  return state.accounts.filter((a) => accountTruth(a, state, now).kind === "STALE");
}

/** Oldest per-account balance date, which is what the snapshot's numbers really date from. */
export function oldestBalanceDate(accounts: FinanceAccountState[]) {
  const dates = accounts.map((a) => Date.parse(a.balanceAsOf || a.balanceUpdatedAt || "")).filter(Number.isFinite);
  return dates.length ? new Date(Math.min(...dates)).toISOString() : null;
}

/* ───────── Accounts ───────── */

export type AccountGroupId = "CASH" | "CREDIT" | "BUSINESS" | "INVESTMENTS" | "OTHER";
export const ACCOUNT_GROUPS: Array<{ id: AccountGroupId; label: string }> = [
  { id: "CASH", label: "CASH / DEBIT" },
  { id: "CREDIT", label: "CREDIT" },
  { id: "BUSINESS", label: "BUSINESS" },
  { id: "INVESTMENTS", label: "INVESTMENTS" },
  { id: "OTHER", label: "OTHER" },
];

export function accountGroup(account: FinanceAccountState): AccountGroupId {
  if (account.ownership === "BUSINESS") return "BUSINESS";
  if (account.type === "depository") return "CASH";
  if (account.type === "credit" || account.type === "loan") return "CREDIT";
  if (account.type === "investment") return "INVESTMENTS";
  return "OTHER";
}

export type Scope = "ALL" | "PERSONAL" | "BUSINESS";
export function inScope(account: FinanceAccountState, scope: Scope) {
  if (scope === "ALL") return true;
  if (scope === "BUSINESS") return account.ownership === "BUSINESS";
  return account.ownership !== "BUSINESS";
}

export type AccountView = FinanceAccountState & {
  group: AccountGroupId;
  liability: FinanceLiabilityState | null;
  utilization: number | null;
  overdue: boolean;
};

export function isPastDue(liability: FinanceLiabilityState | null, balance: number, now = Date.now()) {
  if (!liability) return false;
  if (liability.isOverdue) return true;
  const due = liability.due ? Date.parse(liability.due + (liability.due.length === 10 ? "T23:59:59" : "")) : NaN;
  return Number.isFinite(due) && due < now && balance > 0;
}

export function accountViews(state: FinanceRuntimeState, now = Date.now()): AccountView[] {
  return state.accounts.map((account) => {
    const liability = state.liabilities.find((l) => l.accountKey === account.key) ?? null;
    const isDebt = account.type === "credit" || account.type === "loan";
    const utilization = isDebt && account.limit && account.limit > 0 ? Math.max(0, account.current) / account.limit : null;
    return { ...account, group: accountGroup(account), liability, utilization, overdue: isDebt && isPastDue(liability, account.current, now) };
  });
}

/* ───────── Credit + debt ───────── */

export type CreditUtilization = { used: number; limit: number; ratio: number; cardsWithoutLimit: number } | null;
export function creditUtilization(accounts: AccountView[]): CreditUtilization {
  const cards = accounts.filter((a) => a.type === "credit" && a.ownership !== "AUTHORIZED_USER");
  const known = cards.filter((a) => a.limit && a.limit > 0);
  if (!known.length) return null;
  const used = known.reduce((n, a) => n + cents(Math.max(0, a.current)), 0) / 100;
  const limit = known.reduce((n, a) => n + cents(a.limit ?? 0), 0) / 100;
  return { used, limit, ratio: limit > 0 ? used / limit : 0, cardsWithoutLimit: cards.length - known.length };
}

/** Credit score on record: from a real report Dwight supplied (lib/finance-credit.ts). Never estimated. */
export const CREDIT_SCORE = {
  connected: true as const,
  label: String(CREDIT_REPORT.score),
  detail: `${CREDIT_REPORT.model} · ${CREDIT_REPORT.bureau} · report of ${CREDIT_REPORT.asOf}`,
};

/* ───────── Goals ───────── */

export type GoalPriority = "ACTIVE" | "NEXT" | "LATER" | "FUTURE";
export type FinanceGoal = {
  id: string;
  name: string;
  /** NET_WORTH goals track adjusted net worth; SAVINGS goals track the amount you've set aside. */
  kind: "NET_WORTH" | "SAVINGS";
  target: number | null;
  funded: number | null;
  targetDate: string;
  priority: GoalPriority;
  why: string;
  funding: string;
  requirements: string;
};
export const FINANCE_GOALS_KEY = "jarvis-finance-goals-v1";

export const DEFAULT_FINANCE_GOALS: FinanceGoal[] = [
  { id: "net-worth", name: "NET WORTH", kind: "NET_WORTH", target: 2000, funded: null, targetDate: "", priority: "ACTIVE", why: "First capital milestone: own more than you owe, by $2,000.", funding: "True free cash after obligations", requirements: "" },
  { id: "move-out", name: "MOVE OUT", kind: "SAVINGS", target: null, funded: null, targetDate: "", priority: "NEXT", why: "Deposit, first month, moving costs, furniture, utility setup and a cash buffer.", funding: "", requirements: "Housing budget, move-in capital, cash floor and income consistency are not set yet." },
  { id: "car", name: "CAR · GR SUPRA", kind: "SAVINGS", target: null, funded: null, targetDate: "", priority: "LATER", why: "Purchase price or down payment, tax, insurance and a maintenance reserve.", funding: "", requirements: "Price, down payment, insurance quote and post-purchase cash floor are not set yet." },
  { id: "hundred-m", name: "$100M CASH", kind: "SAVINGS", target: 100_000_000, funded: null, targetDate: "", priority: "FUTURE", why: "The long-range destination, reached through the smaller stages.", funding: "", requirements: "" },
];

export const PRIORITY_ORDER: GoalPriority[] = ["ACTIVE", "NEXT", "LATER", "FUTURE"];

export function parseGoals(raw: string | null): FinanceGoal[] {
  if (!raw) return DEFAULT_FINANCE_GOALS;
  try {
    const parsed = JSON.parse(raw) as FinanceGoal[];
    if (!Array.isArray(parsed)) return DEFAULT_FINANCE_GOALS;
    return parsed.filter((g) => g && typeof g.id === "string" && typeof g.name === "string").map((g) => ({
      ...g,
      kind: g.kind === "NET_WORTH" ? "NET_WORTH" : "SAVINGS",
      target: typeof g.target === "number" && Number.isFinite(g.target) ? g.target : null,
      funded: typeof g.funded === "number" && Number.isFinite(g.funded) ? g.funded : null,
      priority: PRIORITY_ORDER.includes(g.priority) ? g.priority : "LATER",
      targetDate: typeof g.targetDate === "string" ? g.targetDate : "",
      why: String(g.why ?? ""), funding: String(g.funding ?? ""), requirements: String(g.requirements ?? ""),
    }));
  } catch {
    return DEFAULT_FINANCE_GOALS;
  }
}

export type GoalProgress = { current: number | null; target: number | null; remaining: number | null; ratio: number | null; reached: boolean };
export function goalProgress(goal: FinanceGoal, netWorth: number): GoalProgress {
  const current = goal.kind === "NET_WORTH" ? netWorth : goal.funded;
  if (goal.target == null || goal.target <= 0 || current == null) return { current, target: goal.target, remaining: null, ratio: null, reached: false };
  const remaining = Math.max(0, (cents(goal.target) - cents(current)) / 100);
  return { current, target: goal.target, remaining, ratio: Math.max(0, Math.min(1, current / goal.target)), reached: current >= goal.target };
}

export function activeGoal(goals: FinanceGoal[]) {
  return goals.find((g) => g.priority === "ACTIVE") ?? null;
}

/* ───────── Overview numbers ───────── */

export function financeOverview(state: FinanceRuntimeState, scope: Scope = "ALL") {
  const accounts = state.accounts.filter((a) => inScope(a, scope));
  const totals = financeTotals(accounts);
  return { ...totals, accounts };
}

/* ───────── Next move (decision layer) ───────── */

export type FinanceMove = { title: string; why: string; action: string; effect?: string };
export type FinancePlan = { primary: FinanceMove; secondary: FinanceMove | null; evidence: string[] };

/** Cash floor before goals (same $2,500 rule the stage model already used). */
export const CASH_FLOOR = 2_500;
const usd = (value: number) => value.toLocaleString("en-US", { style: "currency", currency: "USD" });

export function financePlan(state: FinanceRuntimeState, goals: FinanceGoal[], now = Date.now()): FinancePlan {
  const truth = sourceTruth(state, now);
  const views = accountViews(state, now);
  const totals = financeTotals(state.accounts);
  const goal = activeGoal(goals);
  const progress = goal ? goalProgress(goal, totals.personalNetWorth) : null;
  const ownCards = views.filter((a) => (a.type === "credit" || a.type === "loan") && a.ownership !== "AUTHORIZED_USER" && a.current > 0);
  const overdue = views.filter((a) => a.overdue && a.ownership !== "AUTHORIZED_USER");
  const missingApr = ownCards.filter((a) => a.liability?.apr == null || a.liability.apr <= 0);
  const evidence = [
    ...(staleAccounts(state, now).length ? [`Accounts on old numbers: ${staleAccounts(state, now).map((a) => a.name).join(", ")}`] : []),
    `Data source: ${truth.label.toLowerCase()} — ${truth.detail}`,
    `As of: ${state.asOf.slice(0, 10)}${oldestBalanceDate(state.accounts) ? ` (oldest balance ${oldestBalanceDate(state.accounts)!.slice(0, 10)})` : ""}`,
    `Bank cash (all depository): ${usd(totals.liquidity)} · personal ${usd(totals.personalCash)} · business ${usd(totals.businessCash)}`,
    `Personal debt: ${usd(totals.personalDebt)} across ${ownCards.length} account${ownCards.length === 1 ? "" : "s"} with a balance`,
    `Adjusted net worth: ${usd(totals.personalNetWorth)} (authorized-user balance ${usd(totals.authorizedUserBalance)} excluded)`,
    `APR known for ${ownCards.length - missingApr.length} of ${ownCards.length} balances`,
    `Transactions / income / spending: ${state.transactionHistory}`,
    `Credit: ${CREDIT_REPORT.model} ${CREDIT_REPORT.score} (${CREDIT_REPORT.bureau}, ${CREDIT_REPORT.asOf}) · utilization ${CREDIT_REPORT.utilizationPct}% incl. authorized-user card`,
    ...CREDIT_REPORT.unitemized.map((u) => `Not in net worth yet: ${u.name} (${u.note})`),
    goal && progress ? `Active goal: ${goal.name} ${goal.target != null ? usd(goal.target) : "(no target)"}${progress.remaining != null ? ` · ${usd(progress.remaining)} to go` : ""}` : "Active goal: none set",
  ];

  const moneyMoves: FinanceMove[] = [];
  if (overdue.length) {
    const reported = overdue.reduce((sum, a) => sum + (a.liability?.pastDue ?? 0), 0);
    const names = overdue.map((a) => `${a.institution === "CAPITAL ONE" ? "Capital One " : "RBFCU "}${a.name.toLowerCase()}`).join(" and ");
    moneyMoves.push({
      title: `Bring ${names} current${reported ? ` (${usd(reported)} reported past due)` : ""}.`,
      why: `${overdue.length === 1 ? "It is" : "They are"} reported late on your credit report. Each new late mark costs more than any other move here, and stopping it is step one of rebuilding credit.`,
      action: `Call each issuer, confirm the exact amount to bring the account current, and pay that first.${overdue.map((a) => (a.liability?.pastDue ? ` ${a.name}: ${usd(a.liability.pastDue)} reported.` : "")).join("")} Then turn on autopay for the minimum.`,
    });
  }
  const overLimit = ownCards.filter((a) => a.limit && a.current > a.limit);
  if (overLimit.length) {
    const gap = overLimit.reduce((sum, a) => sum + (a.current - (a.limit ?? 0)), 0);
    moneyMoves.push({
      title: `Get ${overLimit.length === 1 ? overLimit[0].name.toLowerCase() : `${overLimit.length} cards`} back under the limit (${usd(gap)} over).`,
      why: "Over-limit balances hurt your score the most after late payments, and they can trigger fees.",
      action: overLimit.map((a) => `${a.name}: pay ${usd(a.current - (a.limit ?? 0))} to reach the limit.`).join(" "),
    });
  }
  if (ownCards.length && !missingApr.length) {
    const top = [...ownCards].sort((a, b) => (b.liability?.apr ?? 0) - (a.liability?.apr ?? 0))[0];
    moneyMoves.push({
      title: `Pay down ${top.name}.`,
      why: `It carries the highest known APR (${top.liability?.apr}%) on ${usd(top.current)}.`,
      action: "Send true free cash here after every minimum is paid, before adding to goals.",
    });
  } else if (ownCards.length) {
    moneyMoves.push({
      title: "Keep minimums current; hold extra cash until APRs are known.",
      why: `${missingApr.length} balance${missingApr.length === 1 ? " has" : "s have"} no APR on record, so JARVIS can't tell whether paying debt or building cash returns more.`,
      action: "Add each card's APR (statement or issuer app); then JARVIS ranks the payoff order.",
    });
  }
  if (totals.liquidity < CASH_FLOOR) {
    moneyMoves.push({
      title: `Build cash to the ${usd(CASH_FLOOR)} floor.`,
      why: `Bank cash is ${usd(totals.liquidity)}; below the floor, one surprise bill becomes new debt.`,
      action: `Direct the next ${usd(CASH_FLOOR - totals.liquidity)} of true free cash to savings before discretionary spending.`,
    });
  }
  if (goal && progress && progress.remaining != null && !progress.reached) {
    moneyMoves.push({
      title: `Close the ${usd(progress.remaining)} gap to your ${goal.name.toLowerCase()} goal.`,
      why: `${goal.name} is ${usd(progress.current ?? 0)} of ${usd(goal.target ?? 0)}.`,
      action: "Allocate true free cash here once obligations are covered. Payouts count only after they land.",
      effect: progress.ratio != null ? `Currently ${Math.round(progress.ratio * 100)}% of the milestone.` : undefined,
    });
  }
  if (goal && progress?.reached) {
    moneyMoves.push({ title: `${goal.name} milestone reached.`, why: `${usd(progress.current ?? 0)} ≥ ${usd(goal.target ?? 0)}.`, action: "Approve the next milestone in Goals; JARVIS won't raise it on its own." });
  }
  if (!moneyMoves.length) {
    moneyMoves.push({ title: "Set your next capital goal.", why: "No active goal and no known debt or cash shortfall.", action: "Add or activate a goal in Goals." });
  }

  if (truth.kind !== "LIVE") {
    const old = staleAccounts(state, now);
    const names = old.slice(0, 4).map((a) => a.name.toLowerCase()).join(", ") + (old.length > 4 ? ` and ${old.length - 4} more` : "");
    return {
      primary: {
        title: truth.kind === "MANUAL" ? "Confirm your real balances first." : `Update the ${old.length} account${old.length === 1 ? "" : "s"} still on old numbers.`,
        why: truth.kind === "MANUAL"
          ? `Every number here is an old snapshot, not a live bank feed. JARVIS won't size a money move on numbers it can't trust.`
          : `${names} ${old.length === 1 ? "is" : "are"} still on old numbers, so totals may be wrong. JARVIS won't size a money move until they're current.`,
        action: "Refresh them through Plaid, or send JARVIS a screenshot of each balance (and card APRs).",
      },
      secondary: { ...moneyMoves[0], title: `Then: ${moneyMoves[0].title}`, why: `${moneyMoves[0].why} (based on the snapshot)` },
      evidence,
    };
  }
  return { primary: moneyMoves[0], secondary: moneyMoves[1] ?? null, evidence };
}
