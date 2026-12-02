/**
 * Stage 04 · Authoritative trading state.
 *
 * The local JARVIS server is the only authority for trading state. Every committed
 * change carries an authority stamp: an epoch (the lineage of the durable checkpoint)
 * and a revision that only ever increases, including across restarts. Every client,
 * desktop or phone, accepts a state only when its stamp is newer than what it already
 * shows, so a reordered, duplicated or stale response can never move a screen backwards.
 *
 * Pure: no IO, no clock reads except through arguments. Shared by server and browser.
 */

export type TradingAuthority = {
  /** Server process that committed the state; a new epoch starts on every restart. */
  epoch: string;
  /** Strictly increasing, persisted with the checkpoint and continued across restarts. */
  revision: number;
  /** Server clock time the revision was committed. */
  committedAt: string;
};

export type AuthorityStamp = Pick<TradingAuthority, "epoch" | "revision"> | null | undefined;

export function newEpoch(now: number = Date.now(), random: number = Math.random()): string {
  return "e" + now.toString(36) + "-" + Math.floor(random * 0x7fffffff).toString(36);
}

/** The next stamp after `prior` (or the first stamp of a new lineage). */
export function nextAuthority(prior: AuthorityStamp, nowIso: string, epoch?: string): TradingAuthority {
  if (prior && Number.isFinite(prior.revision)) {
    return { epoch: prior.epoch, revision: prior.revision + 1, committedAt: nowIso };
  }
  return { epoch: epoch ?? newEpoch(Date.parse(nowIso) || Date.now()), revision: 1, committedAt: nowIso };
}

/**
 * Should a client showing `current` replace it with `incoming`?
 * - nothing shown yet: accept anything;
 * - incoming without a stamp: only if nothing stamped is shown (legacy server);
 * - same epoch: only a strictly higher revision;
 * - different epoch: the server's durable lineage was reset. Accept it, because the
 *   server is the sole authority, but only when it is not an older response from
 *   the previous lineage (committedAt must not go backwards).
 */
export function acceptsAuthority(
  current: (AuthorityStamp & { committedAt?: string }) | null | undefined,
  incoming: (AuthorityStamp & { committedAt?: string }) | null | undefined,
): boolean {
  if (!current) return true;
  if (!incoming) return false;
  if (incoming.epoch === current.epoch) return incoming.revision > current.revision;
  const currentAt = Date.parse(current.committedAt ?? "");
  const incomingAt = Date.parse(incoming.committedAt ?? "");
  return !Number.isFinite(currentAt) || !Number.isFinite(incomingAt) || incomingAt >= currentAt;
}

/** Pick the most advanced of several stored copies of the state (memory, cache, disk). */
export function mostAuthoritative<T extends { authority?: TradingAuthority }>(...candidates: Array<T | null | undefined>): T | null {
  let best: T | null = null;
  for (const candidate of candidates) {
    if (!candidate) continue;
    if (!best) { best = candidate; continue; }
    const a = best.authority, b = candidate.authority;
    // Revisions are durable and keep counting across server restarts (each restart gets
    // a new epoch), so the higher revision is the more advanced copy; ties go to the
    // later commit time.
    if (!a && b) best = candidate;
    else if (a && b && (b.revision > a.revision
      || (b.revision === a.revision && Date.parse(b.committedAt) > Date.parse(a.committedAt)))) best = candidate;
  }
  return best;
}

/**
 * Why an observation changed nothing. NOT_DURABLE: the reading was valid, but its
 * checkpoint could not be saved, so it was not published (a restart would lose it).
 */
export type ObservationRejection = "STALE" | "DUPLICATE" | "FUTURE" | "NOT_DURABLE";

/** How far ahead of the server clock an observation may claim to be (clock skew allowance). */
export const FUTURE_TOLERANCE_MS = 120_000;

/**
 * Decide whether an observation may change the authoritative state.
 * Equal timestamps with different content are accepted: one frame can yield a closure
 * and a follow-up read. An identical repeat is a duplicate and changes nothing.
 */
export function screenObservation(input: {
  incomingAt: number;
  priorAt: number;
  nowMs: number;
  fingerprint: string;
  priorFingerprint: string | null | undefined;
}): ObservationRejection | null {
  const { incomingAt, priorAt, nowMs, fingerprint, priorFingerprint } = input;
  if (Number.isFinite(incomingAt) && incomingAt > nowMs + FUTURE_TOLERANCE_MS) return "FUTURE";
  if (Number.isFinite(incomingAt) && Number.isFinite(priorAt) && incomingAt < priorAt) return "STALE";
  if (priorFingerprint && fingerprint === priorFingerprint) return "DUPLICATE";
  return null;
}

/** Stable fingerprint of an observation input (key order independent). */
export function observationFingerprint(value: unknown): string {
  const seen = new WeakSet<object>();
  const walk = (v: unknown): unknown => {
    if (v === null || typeof v !== "object") return v;
    if (seen.has(v as object)) return null;
    seen.add(v as object);
    if (Array.isArray(v)) return v.map(walk);
    return Object.keys(v as Record<string, unknown>).sort().reduce<Record<string, unknown>>((out, key) => {
      out[key] = walk((v as Record<string, unknown>)[key]);
      return out;
    }, {});
  };
  return JSON.stringify(walk(value));
}

/* ------------------------------------------------------------------ */
/* Freshness: each value carries its own evidence age                  */
/* ------------------------------------------------------------------ */

export type FreshnessState = "LIVE" | "STALE" | "NONE";
export type ValueFreshness = { at: string | null; ageMs: number | null; state: FreshnessState };

/** Age limits per value. Price and P&L change tick by tick; position and orders change rarely. */
export const FRESHNESS_LIMITS_MS = {
  connection: 45_000,
  position: 45_000,
  price: 15_000,
  pnl: 15_000,
  orders: 45_000,
} as const;

function ageOf(at: string | null | undefined, nowMs: number, limit: number): ValueFreshness {
  const parsed = Date.parse(at ?? "");
  if (!Number.isFinite(parsed)) return { at: null, ageMs: null, state: "NONE" };
  const ageMs = Math.max(0, nowMs - parsed);
  return { at: new Date(parsed).toISOString(), ageMs, state: ageMs <= limit ? "LIVE" : "STALE" };
}

type FreshnessSource = {
  account?: { connection?: string; lastObservedAt?: string | null } | null;
  observer?: {
    status?: string;
    observedAt?: string | null;
    positionObservedAt?: string | null;
    currentPriceAt?: string | null;
    openPnlAt?: string | null;
    detailsObservedAt?: string | null;
    protectiveOrders?: Array<{ lastSeenAt?: string | null }> | null;
  } | null;
};

export type TradingFreshness = {
  connection: ValueFreshness & { link: string };
  position: ValueFreshness;
  price: ValueFreshness;
  pnl: ValueFreshness;
  orders: ValueFreshness;
};

/** Computed on the server clock at read time so every client sees the same ages. */
export function tradingFreshness(state: FreshnessSource, nowMs: number): TradingFreshness {
  const observer = state.observer ?? null;
  const orderTimes = (observer?.protectiveOrders ?? []).map((order) => Date.parse(order.lastSeenAt ?? "")).filter(Number.isFinite);
  const ordersAt = orderTimes.length ? new Date(Math.max(...orderTimes)).toISOString() : null;
  const connectionAge = ageOf(state.account?.lastObservedAt, nowMs, FRESHNESS_LIMITS_MS.connection);
  return {
    connection: { ...connectionAge, link: state.account?.connection ?? "DISCONNECTED" },
    position: ageOf(observer?.positionObservedAt ?? (observer?.status === "OPEN" ? observer?.observedAt : null), nowMs, FRESHNESS_LIMITS_MS.position),
    price: ageOf(observer?.currentPriceAt, nowMs, FRESHNESS_LIMITS_MS.price),
    pnl: ageOf(observer?.openPnlAt, nowMs, FRESHNESS_LIMITS_MS.pnl),
    // No protective order on screen means no order evidence: NONE, never a borrowed timestamp.
    orders: ageOf(ordersAt, nowMs, FRESHNESS_LIMITS_MS.orders),
  };
}

/** Short label for a value's age, e.g. "3s ago", "2m ago", "—". */
export function ageLabel(freshness: ValueFreshness | null | undefined): string {
  if (!freshness || freshness.ageMs == null) return "—";
  const seconds = Math.round(freshness.ageMs / 1000);
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  return `${Math.round(minutes / 60)}h ago`;
}

/* ------------------------------------------------------------------ */
/* Client rules (pure, shared by every screen and the tests)           */
/* ------------------------------------------------------------------ */

type StampedResponse = {
  state?: { authority?: TradingAuthority; account?: { lastObservedAt?: string | null } } | null;
  authority?: TradingAuthority | null;
};

/** A screen applies a response only when its authority stamp is newer; legacy servers fall back to observation time. */
export function shouldApplyTradingResponse(current: StampedResponse | null | undefined, next: StampedResponse): boolean {
  if (!next.state) return false;
  if (!current?.state) return true;
  const currentStamp = current.authority ?? current.state.authority ?? null;
  const nextStamp = next.authority ?? next.state.authority ?? null;
  if (currentStamp || nextStamp) return acceptsAuthority(currentStamp, nextStamp);
  const priorAt = Date.parse(current.state.account?.lastObservedAt ?? "");
  const nextAt = Date.parse(next.state.account?.lastObservedAt ?? "");
  return !(Number.isFinite(priorAt) && (!Number.isFinite(nextAt) || nextAt < priorAt));
}

/** Server clock minus device clock, from one request (server time at the round-trip midpoint). */
export function clockOffset(servedAt: string | null | undefined, sentAt: number, receivedAt: number): number | null {
  const served = Date.parse(servedAt ?? "");
  if (!Number.isFinite(served) || receivedAt < sentAt) return null;
  return served - (sentAt + receivedAt) / 2;
}
