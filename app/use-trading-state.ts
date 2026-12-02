"use client";

/**
 * Stage 04 · One authoritative trading feed for every JARVIS screen.
 *
 * All pages (trading cockpit, Floor, domain goals, cloud mirror) read the same
 * /api/trading/state through this single shared poller. A response is applied only
 * when its authority stamp is newer than the one already shown (see
 * lib/trading-authority.ts), so a slow, reordered or duplicated response can never
 * move any screen backwards, and desktop and phone converge on the same revision.
 */

import { useEffect, useSyncExternalStore } from "react";
import { clockOffset, shouldApplyTradingResponse as shouldApply, type TradingAuthority, type TradingFreshness } from "../lib/trading-authority";

export type TradingStateResponse<S = Record<string, unknown>> = {
  state?: S & { authority?: TradingAuthority; account?: { lastObservedAt?: string | null } };
  durableTradeCount?: number | null;
  observerDiagnostics?: unknown;
  observing?: boolean;
  authority?: TradingAuthority | null;
  freshness?: TradingFreshness;
  servedAt?: string;
};

type Snapshot = { data: TradingStateResponse | null; error: boolean; receivedAt: number | null };

const FAST_MS = 2_000;
let snapshot: Snapshot = { data: null, error: false, receivedAt: null };
const listeners = new Set<() => void>();
let subscribers = 0;
let timer: number | null = null;
let inflight: Promise<void> | null = null;
/** Server clock minus this device's clock, so every device measures ages on the server's clock. */
let serverOffsetMs = 0;

/** "Now" on the JARVIS server's clock (falls back to the local clock before the first response). */
export function serverNow(): number {
  return Date.now() + serverOffsetMs;
}


function emit() {
  for (const listener of listeners) listener();
}

async function refresh(): Promise<void> {
  if (inflight) return inflight;
  inflight = (async () => {
    try {
      const sentAt = Date.now();
      const response = await fetch("/api/trading/state", { cache: "no-store" });
      if (!response.ok) throw new Error("state unavailable");
      const next = (await response.json()) as TradingStateResponse;
      const offset = clockOffset(next.servedAt, sentAt, Date.now());
      const apply = shouldApply(snapshot.data, next);
      // Freshness is recomputed by the server on every read; keep ages current even
      // when the state itself has not changed (same revision).
      const sameRevision = !apply && Boolean(next.state) && snapshot.data
        && (next.authority?.revision ?? -1) === (snapshot.data.authority?.revision ?? -2)
        && next.authority?.epoch === snapshot.data.authority?.epoch;
      // Only a current response (newer or same revision) may set the server clock: a delayed,
      // cached or replayed older response must not skew every age on this device.
      if ((apply || sameRevision) && offset !== null) serverOffsetMs = offset;
      if (apply) snapshot = { data: next, error: false, receivedAt: Date.now() };
      // Same revision = same committed state, but read-time fields (phase, freshness,
      // diagnostics, durable count) are recomputed by the server on every read: take them all.
      else if (sameRevision) snapshot = { data: next, error: false, receivedAt: Date.now() };
      else if (snapshot.error) snapshot = { ...snapshot, error: false };
      else return;
      emit();
    } catch {
      if (!snapshot.error) {
        snapshot = { ...snapshot, error: true };
        emit();
      }
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

function start() {
  if (typeof window === "undefined" || timer !== null) return;
  void refresh();
  timer = window.setInterval(() => {
    if (typeof document !== "undefined" && document.hidden) return;
    void refresh();
  }, FAST_MS);
}

function stop() {
  if (timer !== null && typeof window !== "undefined") window.clearInterval(timer);
  timer = null;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const getSnapshot = () => snapshot;
const serverSnapshot: Snapshot = { data: null, error: false, receivedAt: null };

/** Shared authoritative trading state. Every caller sees the same accepted revision. */
export function useTradingState<S = Record<string, unknown>>(): {
  data: TradingStateResponse<S> | null;
  error: boolean;
  refresh: () => Promise<void>;
} {
  useEffect(() => {
    subscribers += 1;
    start();
    return () => {
      subscribers -= 1;
      if (subscribers <= 0) {
        subscribers = 0;
        stop();
      }
    };
  }, []);
  const current = useSyncExternalStore(subscribe, getSnapshot, () => serverSnapshot);
  return { data: current.data as TradingStateResponse<S> | null, error: current.error, refresh };
}

/** For non-React callers (the cloud mirror): the newest accepted state, refreshed now. */
/** Null when the latest refresh failed, so callers can show the feed as failed instead of stale data as live. */
export async function readAuthoritativeTradingState(): Promise<TradingStateResponse | null> {
  await refresh();
  return snapshot.error ? null : snapshot.data;
}
