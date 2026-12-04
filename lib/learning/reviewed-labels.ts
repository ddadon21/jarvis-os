import type { LabeledTrade } from "./types.ts";

export type ObserverReviewLabel = {
  trade_id: string;
  review_id: string;
  as_of: string;
  disposition: "DISPUTED" | "VALIDATED" | "TRADER_CORRECTION";
  projection: Record<string, unknown> | null;
};

/** Rows arrive ordered by trade, newest evidence first and earliest recorded review first on ties. */
export function reviewedTradeLabels(rows: readonly ObserverReviewLabel[]): LabeledTrade[] {
  const current = new Map<string, ObserverReviewLabel>();
  for (const row of rows) {
    const existing = current.get(row.trade_id);
    // The review function projects the first positive review at a given evidence time.
    // A dispute at that same time blocks learning until newer evidence is reviewed.
    if (!existing || (row.as_of === existing.as_of && row.disposition === "DISPUTED")) {
      current.set(row.trade_id, row);
    }
  }

  const trades: LabeledTrade[] = [];
  for (const review of current.values()) {
    const row = review.projection;
    if ((review.disposition !== "VALIDATED" && review.disposition !== "TRADER_CORRECTION") || !row) continue;
    if (row.status !== "CLOSED" || typeof row.symbol !== "string" || !row.symbol.trim()
      || (row.side !== "LONG" && row.side !== "SHORT")) continue;
    const openedAt = dateField(row.opened_at);
    const closedAt = dateField(row.closed_at);
    const entryPrice = numericField(row.entry_price);
    const exitPrice = numericField(row.exit_price);
    if (!openedAt || !closedAt || Date.parse(closedAt) < Date.parse(openedAt) || entryPrice == null || exitPrice == null) continue;
    trades.push({
      id: review.trade_id, symbol: row.symbol, side: row.side, openedAt, closedAt, entryPrice, exitPrice,
      preparedAt: dateField(row.prepared_at),
      initialStop: numericField(row.initial_stop),
      initialTarget: numericField(row.initial_target),
      realizedPnl: numericField(row.realized_pnl),
      review: { id: review.review_id, asOf: review.as_of, disposition: review.disposition },
    });
  }
  return trades.sort((left, right) => Date.parse(left.openedAt) - Date.parse(right.openedAt));
}

function dateField(value: unknown): string | null {
  return typeof value === "string" && Number.isFinite(Date.parse(value)) ? value : null;
}

function numericField(value: unknown): number | null {
  if (typeof value !== "number" && !(typeof value === "string" && value.trim())) return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}
