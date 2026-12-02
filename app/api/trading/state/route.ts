import { getTradingState, tradingAuthorityHealth } from "../../../../lib/trading-runtime";
import { tradingFreshness } from "../../../../lib/trading-authority";
import { countStoredTrades } from "../../../../lib/trading-store";
import { observerPhase } from "../../../../lib/trading-phase";
import { latestObserverDiagnostics } from "../../../../lib/observer-diagnostics";

export const runtime = "nodejs";

export async function GET() {
  const [state, durableTradeCount, observerDiagnostics] = await Promise.all([getTradingState(), countStoredTrades(), latestObserverDiagnostics()]);
  const now = Date.now();
  // Internal bookkeeping stays on the server (D6).
  const { lastObservationFingerprint: _fingerprint, rejectedObservation: _rejected, ...publicState } = state;
  return Response.json({
    state: {
      ...publicState,
      // One of exactly five phases, computed at read time so ORDER_FILLED expires on schedule.
      observer: state.observer ? { ...state.observer, phase: observerPhase(state.observer, now) } : state.observer,
    },
    durableTradeCount,
    observerDiagnostics,
    observing: state.account.connection === "OBSERVING" || state.account.connection === "DEGRADED",
    // Stage 04: the server is the sole authority. Clients apply a state only when this
    // stamp is newer than the one they show; each value carries its own evidence age,
    // computed on the server clock so desktop and phone show the same ages.
    authority: state.authority ?? null,
    freshness: tradingFreshness(state, now),
    authorityHealth: tradingAuthorityHealth(),
    servedAt: new Date(now).toISOString(),
  }, { headers: { "Cache-Control": "no-store" } });
}
