/**
 * Risk evidence for an order being prepared or working (live defects D1–D3, 2026-12-02).
 *
 * TradingView prints the bracket's dollar risk on the chart ("risk chip"). That number is
 * computed by the platform from the real instrument, so it is stronger evidence than our
 * estimate (contracts × stop distance × the point value of the symbol we read). When the
 * two disagree, the chart wins and the disagreement is flagged. If the chip's implied
 * point value matches the micro/mini sibling of the symbol we read, the symbol itself is
 * in doubt (GC read for MGC multiplies the estimate by 10).
 *
 * Risk alerts fire only on evidence that an order is real: a working order, or a draft
 * ticket whose symbol, side, size, entry and stop held still for DRAFT_STABLE_MS.
 *
 * Pure: no IO, no imports, no clock reads except through arguments.
 */

/** Chart and estimate may differ by this ratio (fees, tick rounding) before it is a mismatch. */
export const RISK_AGREEMENT_RATIO = 1.25;
/** A draft ticket must hold still this long before a risk alert. */
export const DRAFT_STABLE_MS = 10_000;

/** Micro ↔ mini contracts that track the same price with a different point value. */
const SIBLINGS: Record<string, string> = {
  MNQ: "NQ", NQ: "MNQ", MES: "ES", ES: "MES", MYM: "YM", YM: "MYM",
  M2K: "RTY", RTY: "M2K", MGC: "GC", GC: "MGC", MCL: "CL", CL: "MCL",
};

export type RiskMismatch = {
  chartRisk: number;
  estimatedRisk: number;
  /** Dollars per point per contract implied by the chart chip. */
  impliedPointValue: number | null;
  /** The sibling contract the chart chip points to, when it does (symbol in doubt). */
  likelySymbol: string | null;
};

export type RiskEvidence = {
  risk: number | null;
  source: "CHART" | "ESTIMATED" | null;
  mismatch: RiskMismatch | null;
};

function positive(value: number | null | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
}

export function reconcileRisk(input: {
  symbol: string | null;
  quantity: number | null;
  entryPrice: number | null;
  stopPrice: number | null;
  chartRisk: number | null | undefined;
  estimatedRisk: number | null | undefined;
  /** Validated dollars per point for one contract of a symbol (lib/trading-session pointValue). */
  pointValueOf: (symbol: string) => number | null;
}): RiskEvidence {
  const chart = positive(input.chartRisk);
  const estimate = positive(input.estimatedRisk);
  if (chart == null) return { risk: estimate, source: estimate == null ? null : "ESTIMATED", mismatch: null };
  if (estimate == null) return { risk: chart, source: "CHART", mismatch: null };
  const ratio = chart / estimate;
  if (ratio <= RISK_AGREEMENT_RATIO && ratio >= 1 / RISK_AGREEMENT_RATIO) return { risk: chart, source: "CHART", mismatch: null };

  const distance = input.entryPrice != null && input.stopPrice != null ? Math.abs(input.entryPrice - input.stopPrice) : 0;
  const quantity = positive(input.quantity);
  const impliedPointValue = distance > 0 && quantity ? chart / (distance * quantity) : null;
  const root = (input.symbol ?? "").toUpperCase();
  const sibling = SIBLINGS[root] ?? null;
  const siblingValue = sibling ? input.pointValueOf(sibling) : null;
  const likelySymbol = sibling && siblingValue && impliedPointValue
    && impliedPointValue / siblingValue <= RISK_AGREEMENT_RATIO && siblingValue / impliedPointValue <= RISK_AGREEMENT_RATIO
    ? sibling : null;
  return {
    risk: chart,
    source: "CHART",
    mismatch: { chartRisk: chart, estimatedRisk: estimate, impliedPointValue: impliedPointValue == null ? null : Math.round(impliedPointValue * 100) / 100, likelySymbol },
  };
}

/**
 * ONE freshness window for everything about the ticket on screen: the chart chip, the risk
 * warning and the cockpit display all go stale together, so they can never disagree.
 * Same value as the cockpit's observation freshness and the stale-PREPARING phase rule.
 */
export const TICKET_READING_FRESH_MS = 45_000;

/** A gap between ticket readings longer than this restarts the stability timer. */
export const DRAFT_GAP_MS = 15_000;

/** Identity of a draft ticket: anything that changes the planned risk starts a new draft. */
export function draftKey(o: { symbol: string | null; side: string | null; quantity: number | null; entryPrice: number | null; stopPrice: number | null }): string {
  return [o.symbol, o.side, o.quantity, o.entryPrice, o.stopPrice].map((v) => v ?? "").join("|");
}

/**
 * The chart chip counts only when it was read IN THE SAME READING as the ticket now held
 * (riskUsdAt equals the reading time and riskUsdKey equals the ticket), and that reading is
 * current. A value from any earlier reading, even of identical terms, never counts.
 */
export function chipUsable(o: { riskUsd?: number | null; riskUsdKey?: string | null; riskUsdAt?: string | null; observedAt: string | null; symbol: string | null; side: string | null; quantity: number | null; entryPrice: number | null; stopPrice: number | null }, at: string): boolean {
  if (o.riskUsd == null || !o.riskUsdAt || !o.observedAt) return false;
  if (o.riskUsdAt !== o.observedAt || o.riskUsdKey !== draftKey(o)) return false;
  return readingFresh(o.observedAt, at);
}

export type DraftTrack = { key: string; since: string; lastReadAt: string; reads: number };

/**
 * Track a draft ticket across READINGS of it (the observer's own reading time), not
 * uploads: a re-sent old reading does not advance the timer, and a gap between
 * readings longer than DRAFT_GAP_MS starts it again.
 */
export function trackDraft(previous: DraftTrack | null | undefined, key: string | null, readAt: string | null): DraftTrack | null {
  if (!key || !readAt) return null;
  const read = Date.parse(readAt);
  if (!Number.isFinite(read)) return null;
  if (previous?.key === key && previous.lastReadAt) {
    const last = Date.parse(previous.lastReadAt);
    if (read <= last) return previous; // same or older reading: nothing new seen
    if (read - last <= DRAFT_GAP_MS) return { key, since: previous.since, lastReadAt: readAt, reads: (previous.reads ?? 1) + 1 };
  }
  return { key, since: readAt, lastReadAt: readAt, reads: 1 };
}

/** Is the ticket reading current? (One window: TICKET_READING_FRESH_MS.) */
export function readingFresh(readAt: string | null | undefined, at: string): boolean {
  const age = Date.parse(at) - Date.parse(readAt ?? "");
  return Number.isFinite(age) && age >= 0 && age <= TICKET_READING_FRESH_MS;
}

/**
 * A risk alert needs a current reading of the ticket (TICKET_READING_FRESH_MS), and then either a
 * working order or a draft seen unchanged in 2+ readings spanning DRAFT_STABLE_MS.
 */
export function riskAlertReady(input: { working: boolean; draft: DraftTrack | null; readAt: string | null | undefined; at: string }): boolean {
  if (!readingFresh(input.readAt, input.at)) return false;
  if (input.working) return true;
  const draft = input.draft;
  if (!draft || (draft.reads ?? 1) < 2) return false;
  const held = Date.parse(draft.lastReadAt) - Date.parse(draft.since);
  return Number.isFinite(held) && held >= DRAFT_STABLE_MS;
}
