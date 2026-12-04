import { getCache } from "./runtime-cache";
import { appendRuntimeEvent, createRuntimeEvent } from "./jarvis-runtime";
import { notifySoon } from "./notify";
import {
  confirmPositionSize, contractQuantity, estimatePnl, executionInstrument, executionPrice, latestObservedMetric, pointValue, positionFinancials, sessionDay,
  type ExecutionTarget, type ObservationSource, type ObservedMetric, type SizeCandidate,
} from "./trading-session";
import { cachedTradingRules, getTradingRules } from "./trading-rules";
import { persistTradingTransition } from "./trading-store";
import { gateOpenRead, nextFilledAt, type OpenCandidate } from "./trading-phase";
import { chipUsable, draftKey, readingFresh, reconcileRisk, riskAlertReady, trackDraft, type DraftTrack, type RiskMismatch } from "./trading-risk-evidence";
import { readTradingCheckpoint, writeTradingCheckpoint } from "./trading-checkpoint";
import type { ScreenProtectiveOrder } from "./trading-frame";
import {
  mostAuthoritative, newEpoch, nextAuthority, observationFingerprint, screenObservation,
  type ObservationRejection, type TradingAuthority,
} from "./trading-authority";

export type TradingConnectionState = "DISCONNECTED" | "CONNECTING" | "OBSERVING" | "DEGRADED";
export type TradingStage = "PASS CURRENT ACCOUNT" | "FIRST PAYOUT" | "REPEAT PAYOUTS" | "SCALE FUNDED CAPITAL";
export type TradingObserverStatus = "FLAT" | "PENDING" | "OPEN" | "UNKNOWN";
export type TradingIntentState = "NONE" | "PREPARING" | "ORDER_WORKING" | "POSITION_OPEN" | "UNKNOWN";
export type TradingRuleSeverity = "WARNING" | "VIOLATION";

export type TradingRuleAlert = {
  id: string;
  rule: "TRADE_COUNT" | "RISK_LIMIT" | "INSTRUMENT_UNVERIFIED";
  severity: TradingRuleSeverity;
  title: string;
  message: string;
  observedAt: string;
  symbol: string | null;
  side: "LONG" | "SHORT" | null;
  tradeNumber: number | null;
  plannedRisk: number | null;
};

export type TradingGuardrailState = {
  rules: {
    maxTradesPerDay: number;
    riskTargetDollars: number;
  };
  todayTradeCount: number;
  remainingTrades: number;
  plannedRisk: number | null;
  /** Calculated dollars to target for an established instrument. */
  plannedReward?: number | null;
  /** CHART: read from TradingView's bracket chips. ESTIMATED: computed from prices and point value. */
  plannedRiskSource?: "CHART" | "ESTIMATED" | null;
  /** A fresh chart chip disagrees with the calculation. It is retained as diagnostic evidence. */
  riskMismatch?: RiskMismatch | null;
  instrumentUnverified?: boolean;
  /** Retains unresolved identity for the same ticket without retaining an old chip value. */
  unverifiedTicketKey?: string | null;
  /** The draft ticket being prepared and since when it has held still (risk alerts wait for it). */
  draft?: DraftTrack | null;
  financials?: ReturnType<typeof positionFinancials>;
  activeAlert: TradingRuleAlert | null;
  eventsToday: TradingRuleAlert[];
};

export type TradingObserverState = {
  status: TradingObserverStatus;
  symbol: string | null;
  side: "LONG" | "SHORT" | null;
  quantity: number | null;
  orderType: "LIMIT" | "STOP" | "MARKET" | null;
  entryPrice: number | null;
  currentPrice: number | null;
  stopPrice: number | null;
  targetPrice: number | null;
  /** Dollars at risk / to target as printed on the chart's bracket chips (positive). */
  riskUsd?: number | null;
  /** When the risk chip was read and the ticket it was read on (see bindChartChip). */
  riskUsdAt?: string | null;
  riskUsdKey?: string | null;
  rewardUsd?: number | null;
  openPnl: number | null;
  confidence: number;
  observedAt: string | null;
  evidence: string[];
  intentState?: TradingIntentState;
  orderTicketVisible?: boolean;
  readingIssue?: string | null;
  detailsObservedAt?: string | null;
  positionObservedAt?: string | null;
  positionHeld?: boolean;
  positionId?: string | null;
  positionOpenedAt?: string | null;
  positionDeviceId?: string | null;
  positionContract?: string | null;
  closedPositionId?: string | null;
  positionClosedAt?: string | null;
  closureEvidence?: string | null;
  protectiveOrders?: ScreenProtectiveOrder[];
  observationSource?: ObservationSource;
  currentPriceAt?: string | null;
  currentPriceSource?: ObservationSource;
  openPnlAt?: string | null;
  openPnlSource?: ObservationSource;
  initialStop?: number | null;
  initialTarget?: number | null;
  initialTargets?: ExecutionTarget[] | null;
  initialEntry?: number | null;
  initialQuantity?: number | null;
  targets?: ExecutionTarget[] | null;
  sizeCandidate?: SizeCandidate | null;
  /** When the current position first became visible (drives the short ORDER_FILLED phase). */
  filledAt?: string | null;
  /** A single OPEN read awaiting confirmation; it is not shown as a fill until confirmed. */
  openCandidate?: OpenCandidate | null;
};

export type TradingAccountState = {
  provider: string;
  propFirm: string | null;
  accountLabel: string;
  accountIdMasked: string | null;
  connection: TradingConnectionState;
  stage: TradingStage;
  startingBalance: number | null;
  balance: number | null;
  equity: number | null;
  openPnl: number;
  closedPnl: number;
  profitTarget: number | null;
  dailyLossLimit: number | null;
  maxLossLimit: number | null;
  lastObservedAt: string | null;
};

export type JournalTrade = {
  id: string;
  externalId: string | null;
  symbol: string;
  side: "LONG" | "SHORT";
  quantity: number;
  status: "OPEN" | "CLOSED";
  entryPrice: number | null;
  exitPrice: number | null;
  stopPrice: number | null;
  targetPrice: number | null;
  openedAt: string;
  closedAt: string | null;
  realizedPnl: number | null;
  fees: number | null;
  source: string;
  setup: string | null;
  htfBias: string | null;
  liquidityContext: string | null;
  zoneContext: string | null;
  confirmation: string | null;
  followedRules: boolean | null;
  notes: string | null;
  /** Learning fields: how the trade was planned and how far price went. */
  initialStop?: number | null;
  initialTarget?: number | null;
  maxQuantity?: number | null;
  mfePrice?: number | null;
  maePrice?: number | null;
  preparedAt?: string | null;
  pnlSource?: "BROKER" | "ESTIMATED" | null;
  sessionDay?: string;
};

export type TradingRuntimeState = {
  version: 1;
  account: TradingAccountState;
  activeGoal: {
    title: TradingStage;
    status: "BLOCKED" | "ACTIVE" | "COMPLETE";
    progress: number | null;
    nextRightStep: string;
  };
  openTrades: JournalTrade[];
  recentTrades: JournalTrade[];
  observer?: TradingObserverState;
  guardrails: TradingGuardrailState;
  journalCount: number;
  /** When the current order preparation / working order first appeared. */
  stagedSince?: string | null;
  today: {
    trades: number;
    wins: number;
    losses: number;
    realizedPnl: number;
  };
  note: string;
  /** Stage 04: authority stamp of the server commit that produced this state. */
  authority?: TradingAuthority;
  /** Set only on a response to a rejected observation (never stored). */
  rejectedObservation?: ObservationRejection;
  /** Fingerprint of the last accepted observation, so an identical repeat changes nothing. */
  lastObservationFingerprint?: string | null;
};

export type TradingObservationInput = {
  connection?: TradingConnectionState;
  observer?: Partial<TradingObserverState>;
  provider?: string;
  propFirm?: string | null;
  accountLabel?: string;
  accountIdMasked?: string | null;
  startingBalance?: number | null;
  balance?: number | null;
  equity?: number | null;
  openPnl?: number;
  closedPnl?: number;
  profitTarget?: number | null;
  dailyLossLimit?: number | null;
  maxLossLimit?: number | null;
  stage?: TradingStage;
  trades?: Array<Partial<JournalTrade> & { symbol: string; side: "LONG" | "SHORT"; status: "OPEN" | "CLOSED" }>;
  observedAt?: string;
};

const STATE_KEY = "jarvis:runtime:trading:v1";
const TTL = 60 * 60 * 24 * 365;

const fallback = globalThis as typeof globalThis & { __jarvisTradingRuntime?: Map<string, unknown> };
const fallbackStore = fallback.__jarvisTradingRuntime ?? new Map<string, unknown>();
fallback.__jarvisTradingRuntime = fallbackStore;

const authorityHealth = globalThis as typeof globalThis & {
  __jarvisTradingAuthorityHealth?: {
    rejected: Record<ObservationRejection, number>;
    lastRejection: { reason: ObservationRejection; observedAt: string | null; at: string } | null;
    checkpointLoaded: boolean;
    /** One shared startup read of the checkpoint; every reader awaits it (no startup race). */
    checkpointLoad?: Promise<TradingRuntimeState | null>;
    /** Commits withheld because their durable checkpoint could not be saved. */
    checkpointFailures?: number;
    lastCheckpointFailureAt?: string | null;
    /** Epoch of this server process; set when the checkpoint is loaded at startup. */
    bootEpoch?: string;
  };
};
const health = authorityHealth.__jarvisTradingAuthorityHealth ?? {
  rejected: { STALE: 0, DUPLICATE: 0, FUTURE: 0, NOT_DURABLE: 0 },
  lastRejection: null,
  checkpointLoaded: false,
};
health.rejected.NOT_DURABLE ??= 0;
health.checkpointFailures ??= 0;
health.lastCheckpointFailureAt ??= null;
authorityHealth.__jarvisTradingAuthorityHealth = health;

/** Observation screening counters since this server process started (read-only view). */
export function tradingAuthorityHealth() {
  return {
    rejected: { ...health.rejected },
    lastRejection: health.lastRejection,
    checkpointFailures: health.checkpointFailures ?? 0,
    lastCheckpointFailureAt: health.lastCheckpointFailureAt ?? null,
  };
}

async function readState(): Promise<TradingRuntimeState | null> {
  let cached: TradingRuntimeState | null = null;
  try {
    cached = (await getCache().get(STATE_KEY)) as TradingRuntimeState | null;
  } catch {
    // Try the in-process copy before disk.
  }
  // The durable checkpoint is read once per server process. Every caller, including the
  // GET fast path outside the write lock, awaits the same read, so no caller can act on
  // an older cache entry while the checkpoint is still loading.
  if (!health.checkpointLoaded) {
    health.checkpointLoad ??= readTradingCheckpoint();
    const disk = await health.checkpointLoad;
    if (!health.checkpointLoaded) {
      health.checkpointLoaded = true;
      const current = (fallbackStore.get(STATE_KEY) as TradingRuntimeState | undefined) ?? null;
      const best = mostAuthoritative(cached, current, disk);
      // This process publishes under its own epoch from its first read, not its first
      // commit: a client still showing a revision from before the restart switches to
      // the recovered state at once (new epoch, newer commit time) instead of holding
      // on to it until the next observation is accepted.
      const now = new Date().toISOString();
      health.bootEpoch ??= newEpoch(Date.parse(now) || Date.now());
      if (best?.authority) {
        fallbackStore.set(STATE_KEY, { ...best, authority: { epoch: health.bootEpoch, revision: best.authority.revision, committedAt: now } });
      } else if (best && best === disk) {
        fallbackStore.set(STATE_KEY, disk);
      }
    }
  }
  const memory = (fallbackStore.get(STATE_KEY) as TradingRuntimeState | undefined) ?? null;
  if (!cached && !memory) {
    const disk = await readTradingCheckpoint();
    if (disk) fallbackStore.set(STATE_KEY, disk);
    return disk;
  }
  return mostAuthoritative(cached, memory);
}

/** Store a state as-is (already stamped). */
async function storeState(state: TradingRuntimeState) {
  fallbackStore.set(STATE_KEY, state);
  try {
    await getCache().set(STATE_KEY, state, { ttl: TTL, tags: ["jarvis-runtime", "jarvis-trading"] });
  } catch {
    // Runtime Cache can be unavailable in local/preview environments.
  }
}

/**
 * Commit a new authoritative state: stamp the next revision, save the durable checkpoint,
 * then publish. Returns null, publishing nothing, when the checkpoint cannot be saved
 * (after one retry): a revision that a restart would lose is never shown to any client.
 */
async function writeState(state: TradingRuntimeState, prior?: TradingRuntimeState | null): Promise<TradingRuntimeState | null> {
  const now = new Date().toISOString();
  const next = nextAuthority(prior?.authority ?? state.authority, now);
  // Each server process publishes under its own epoch while the revision keeps counting.
  // If a checkpoint write was lost before a restart, the recovered state could be older
  // than what a client last saw; a new epoch with a newer commit time lets every client
  // accept the recovered state instead of rejecting it until the revision catches up.
  health.bootEpoch ??= newEpoch(Date.parse(now) || Date.now());
  const committed = { ...state, authority: { ...next, epoch: health.bootEpoch } };
  // Durable first, then publish. NOT_CONFIGURED (no durable path on this host, e.g. tests
  // or a hosted preview) publishes as before; FAILED publishes nothing.
  let saved = await writeTradingCheckpoint(committed);
  if (saved === "FAILED") saved = await writeTradingCheckpoint(committed);
  if (saved === "FAILED") {
    health.checkpointFailures = (health.checkpointFailures ?? 0) + 1;
    health.lastCheckpointFailureAt = now;
    return null;
  }
  await storeState(committed);
  return committed;
}

export async function getTradingState(): Promise<TradingRuntimeState> {
  const existing = await readState();
  if (existing) return existing;
  // Creating the first state is a commit: serialize it with observation commits and
  // re-read inside, so a concurrent reader can never overwrite the first observation.
  return serializeTrading(ensureTradingState);
}

/** Read or create the state. Callers must already hold the trading write lock. */
async function ensureTradingState(): Promise<TradingRuntimeState> {
  const existing = await readState();
  if (existing) return existing;
  const initial = buildState({
    provider: "NOT CONNECTED",
    connection: "DISCONNECTED",
    accountLabel: "CURRENT PROP ACCOUNT",
    stage: "PASS CURRENT ACCOUNT",
    trades: [],
  }, null);
  // An empty starting state carries no evidence, so if it cannot be saved it is served
  // unpublished; it is created again (and saved) on the next commit.
  return (await writeState(initial, null)) ?? { ...initial, authority: nextAuthority(null, new Date().toISOString(), health.bootEpoch) };
}

/**
 * Stage 04: the server is the sole authority for trading state. Browser or cloud
 * snapshots are mirrors and can never replace it, so a restore request returns the
 * current authoritative state unchanged.
 */
export async function restoreTradingState(state: TradingRuntimeState): Promise<TradingRuntimeState> {
  if (!state || state.version !== 1 || !state.account || !state.activeGoal || !Array.isArray(state.openTrades) || !Array.isArray(state.recentTrades)) {
    throw new Error("Invalid trading runtime snapshot.");
  }
  return serializeTrading(ensureTradingState);
}

const tradingWriters = globalThis as typeof globalThis & { __jarvisTradingWrite?: Promise<unknown> };
function serializeTrading<T>(work: () => Promise<T>): Promise<T> {
  const result = (tradingWriters.__jarvisTradingWrite ?? Promise.resolve()).then(work);
  tradingWriters.__jarvisTradingWrite = result.catch(() => undefined);
  return result;
}

export function ingestTradingObservation(
  input: TradingObservationInput,
  options: { durableTrades?: boolean } = {},
): Promise<TradingRuntimeState> {
  return serializeTrading(() => applyTradingObservation(input, options));
}

async function applyTradingObservation(
  input: TradingObservationInput,
  options: { durableTrades?: boolean },
): Promise<TradingRuntimeState> {
  await getTradingRules().catch(() => null);
  const previous = await ensureTradingState();
  // A slower vision response must not replace a more recent screen state, a reading
  // from a clock far in the future is a conflict, and an identical repeat changes nothing.
  const fingerprint = observationFingerprint({ input, durableTrades: options.durableTrades !== false });
  const rejection = screenObservation({
    incomingAt: Date.parse(input.observedAt ?? ""),
    priorAt: Date.parse(previous.account.lastObservedAt ?? ""),
    nowMs: Date.now(),
    fingerprint,
    // Only a reading with its own timestamp can be a duplicate: a repeated body without
    // observedAt is a heartbeat that refreshes the connection on the server clock.
    priorFingerprint: input.observedAt ? previous.lastObservationFingerprint : null,
  });
  if (rejection) {
    health.rejected[rejection] += 1;
    health.lastRejection = { reason: rejection, observedAt: input.observedAt ?? null, at: new Date().toISOString() };
    return { ...previous, rejectedObservation: rejection };
  }
  const built = buildState(input, previous);
  const checkpoint = built.observer;
  // Every accepted observation is committed with the next revision and checkpointed.
  const next = await writeState({ ...built, lastObservationFingerprint: fingerprint }, previous);
  if (!next) {
    // Nothing was published: every screen keeps the last saved state, its evidence ages
    // into STALE, and the Observer's next frame repeats the transition against it.
    health.rejected.NOT_DURABLE += 1;
    health.lastRejection = { reason: "NOT_DURABLE", observedAt: input.observedAt ?? null, at: new Date().toISOString() };
    return { ...previous, rejectedObservation: "NOT_DURABLE" };
  }
  try {
    await persistTradingTransition(previous, next, { trades: options.durableTrades !== false });
  } catch (error) {
    console.warn("Durable trading persistence failed", error instanceof Error ? error.message : error);
  }
  // The identified desktop lifecycle is raw evidence; only the Stage 01 review
  // boundary produces authoritative close side effects.
  if (options.durableTrades === false && (checkpoint?.positionId || checkpoint?.closedPositionId)) return next;

  // A trade that closes keeps its id (it was OPEN before), so "closed" is a status change,
  // not a new trade: notify once for every trade that is closed now and was not before.
  const previouslyClosed = new Set(previous.recentTrades.filter((trade) => trade.status !== "OPEN").map((trade) => trade.id));
  const freshClose = (closedAt: string | null) => !closedAt || Date.now() - Date.parse(closedAt) < 30 * 60_000;
  for (const trade of next.recentTrades.filter((item) => item.status !== "OPEN" && !previouslyClosed.has(item.id) && freshClose(item.closedAt)).slice(0, 10)) {
      const pnl = trade.realizedPnl;
      const outcome = pnl == null ? "result not read" : pnl > 0 ? "WIN" : pnl < 0 ? "LOSS" : "BREAK-EVEN";
      const dollars = pnl == null ? "" : ` ${signedMoney(pnl)}`;
      notifySoon({
        event: "trade.closed",
        title: `${trade.symbol} ${trade.side} closed: ${outcome}${dollars}`,
        message: `${trade.symbol} ${trade.side} ${trade.quantity ? `(${trade.quantity}) ` : ""}closed${trade.exitPrice == null ? "" : ` at ${trade.exitPrice}`}. ${outcome}${dollars}. Journal updated.`,
        spoken: pnl == null
          ? `Your ${trade.symbol} ${trade.side.toLowerCase()} trade closed. I could not read the result yet.`
          : `Your ${trade.symbol} ${trade.side.toLowerCase()} trade closed. ${pnl > 0 ? "A win" : pnl < 0 ? "A loss" : "Break even"}${pnl === 0 ? "" : ` of ${Math.abs(Math.round(pnl))} dollars`}.`,
        dedupeKey: `trade.closed:${trade.id}`,
        priority: "high",
      });
  }

  const previousIds = new Set([...previous.openTrades, ...previous.recentTrades].map((trade) => trade.id));
  const newTrades = [...next.openTrades, ...next.recentTrades].filter((trade) => !previousIds.has(trade.id));
  for (const trade of newTrades.slice(0, 10)) {
    await appendRuntimeEvent(createRuntimeEvent({
      type: trade.status === "OPEN" ? "trading.position_opened" : "trading.trade_closed",
      domain: "TRADING",
      source: `jarvis.trading.${next.account.provider.toLowerCase().replace(/\s+/g, "-")}`,
      importance: trade.status === "OPEN" ? "TIME_SENSITIVE" : "NORMAL",
      summary: trade.status === "OPEN"
        ? `${trade.symbol} ${trade.side} opened · ${trade.quantity} · Jarvis is observing the position.`
        : `${trade.symbol} ${trade.side} closed${trade.realizedPnl == null ? "" : ` · ${signedMoney(trade.realizedPnl)}`} · journal updated.`,
    }));
  }

  if (previous.account.connection !== "OBSERVING" && next.account.connection === "OBSERVING") {
    await appendRuntimeEvent(createRuntimeEvent({
      type: "trading.observer_connected",
      domain: "TRADING",
      source: "jarvis.trading",
      importance: "IMPORTANT",
      summary: `${next.account.provider} trading observer connected. Jarvis can now record account state and trade events.`,
    }));
  }

  const priorObserver = previous.observer;
  const observer = next.observer;
  if (observer && priorObserver?.status !== observer.status) {
    await appendRuntimeEvent(createRuntimeEvent({
      type: `trading.state_${observer.status.toLowerCase()}`,
      domain: "TRADING",
      source: "jarvis.trading.observer",
      importance: observer.status === "OPEN" ? "TIME_SENSITIVE" : "NORMAL",
      summary: summarizeObserverState(observer),
    }));
  }

  if (observer && priorObserver && observer.status === "OPEN") {
    const managementChanges: string[] = [];
    if (changedNumber(priorObserver.quantity, observer.quantity)) managementChanges.push(`size ${displayNumber(priorObserver.quantity)} → ${displayNumber(observer.quantity)}`);
    if (changedNumber(priorObserver.stopPrice, observer.stopPrice)) managementChanges.push(`stop ${displayNumber(priorObserver.stopPrice)} → ${displayNumber(observer.stopPrice)}`);
    if (changedNumber(priorObserver.targetPrice, observer.targetPrice)) managementChanges.push(`target ${displayNumber(priorObserver.targetPrice)} → ${displayNumber(observer.targetPrice)}`);

    if (managementChanges.length > 0) {
      await appendRuntimeEvent(createRuntimeEvent({
        type: "trading.position_managed",
        domain: "TRADING",
        source: "jarvis.trading.observer",
        importance: "NORMAL",
        summary: `${observer.symbol ?? "Position"} managed · ${managementChanges.join(" · ")}`,
      }));
    }
  }

  const priorAlertId = previous.guardrails?.activeAlert?.id ?? null;
  const nextAlert = next.guardrails.activeAlert;
  if (nextAlert && nextAlert.id !== priorAlertId) {
    await appendRuntimeEvent(createRuntimeEvent({
      type: `trading.rule_${nextAlert.rule.toLowerCase()}`,
      domain: "TRADING",
      source: "jarvis.trading.guardrail",
      importance: "TIME_SENSITIVE",
      summary: `${nextAlert.title} · ${nextAlert.message}`,
    }));
  }

  return next;
}

function buildState(input: TradingObservationInput, previous: TradingRuntimeState | null): TradingRuntimeState {
  const observedAt = normalizeDate(input.observedAt) ?? new Date().toISOString();
  const priorAccount = previous?.account;
  const rules = cachedTradingRules();
  const connection = input.connection ?? priorAccount?.connection ?? "DISCONNECTED";
  const observer = bindChartChip(
    normalizeObserver(input.observer, previous?.observer, connection === "OBSERVING" ? observedAt : null),
    input.observer, previous?.observer,
  );

  const staged = observer.status === "PENDING" || (observer.intentState === "PREPARING" && observer.status !== "OPEN");
  const priorStagedSince = previous?.stagedSince ?? null;
  const stagedSince = staged ? (priorStagedSince ?? observer.observedAt ?? observedAt) : observer.status === "OPEN" ? priorStagedSince : null;

  const priorTrades = new Map<string, JournalTrade>();
  for (const trade of [...(previous?.recentTrades ?? []), ...(previous?.openTrades ?? [])]) priorTrades.set(trade.id, trade);

  const incomingTrades = (input.trades ?? []).flatMap((trade) => {
    if (input.observer && trade.status === "OPEN") {
      if (observer.status !== "OPEN" || observer.positionHeld || trade.symbol !== observer.symbol
        || trade.side !== observer.side || observer.quantity == null
        || (observer.positionId && trade.id !== observer.positionId)) return [];
      trade = { ...trade, quantity: observer.quantity, entryPrice: observer.entryPrice };
    }
    if (input.observer && trade.status === "CLOSED" && (observer.status !== "FLAT"
      || (input.observer.closedPositionId && trade.id !== observer.closedPositionId))) return [];
    return [normalizeTrade(trade, input.provider ?? priorAccount?.provider ?? "UNKNOWN", observedAt)];
  });
  const tradeMap = new Map<string, JournalTrade>(priorTrades);
  for (const incoming of incomingTrades) {
    const prior = priorTrades.get(incoming.id);
    tradeMap.set(incoming.id, mergeTrade(prior, incoming, priorStagedSince, rules.pointValues));
  }

  // Track best / worst price reached while each matching position is open.
  const price = observer.currentPrice;
  for (const [id, trade] of tradeMap) {
    if (trade.status !== "OPEN" || price == null) continue;
    if (observer.symbol && trade.symbol.toUpperCase() !== observer.symbol.toUpperCase()) continue;
    const better = (a: number | null | undefined, b: number) => a == null ? b : trade.side === "LONG" ? Math.max(a, b) : Math.min(a, b);
    const worse = (a: number | null | undefined, b: number) => a == null ? b : trade.side === "LONG" ? Math.min(a, b) : Math.max(a, b);
    tradeMap.set(id, { ...trade, mfePrice: better(trade.mfePrice, price), maePrice: worse(trade.maePrice, price) });
  }

  const allTrades = [...tradeMap.values()];
  const openTrades = allTrades.filter((trade) => trade.status === "OPEN").sort(sortNewest);
  const recentTrades = allTrades.filter((trade) => trade.status === "CLOSED").sort(sortNewest).slice(0, 100);

  const account: TradingAccountState = {
    provider: clean(input.provider ?? priorAccount?.provider ?? "NOT CONNECTED", 60),
    propFirm: nullableClean(input.propFirm ?? priorAccount?.propFirm ?? rules.propFirm, 80),
    accountLabel: clean(input.accountLabel ?? priorAccount?.accountLabel ?? rules.accountLabel, 80),
    accountIdMasked: nullableClean(input.accountIdMasked ?? priorAccount?.accountIdMasked ?? null, 40),
    connection,
    stage: input.stage ?? priorAccount?.stage ?? "PASS CURRENT ACCOUNT",
    startingBalance: safeNullable(input.startingBalance ?? priorAccount?.startingBalance ?? null),
    balance: safeNullable(input.balance ?? priorAccount?.balance ?? null),
    equity: safeNullable(input.equity ?? priorAccount?.equity ?? null),
    openPnl: safeNumber(input.openPnl ?? observer.openPnl
      ?? (observer.status === "FLAT" && input.observer?.status === "FLAT" ? 0 : priorAccount?.openPnl) ?? 0),
    closedPnl: safeNumber(input.closedPnl ?? priorAccount?.closedPnl ?? sumPnl(recentTrades)),
    profitTarget: safeNullable(input.profitTarget ?? priorAccount?.profitTarget ?? null),
    dailyLossLimit: safeNullable(input.dailyLossLimit ?? priorAccount?.dailyLossLimit ?? null),
    maxLossLimit: safeNullable(input.maxLossLimit ?? priorAccount?.maxLossLimit ?? null),
    lastObservedAt: connection === "OBSERVING" || connection === "DEGRADED" ? observedAt : (priorAccount?.lastObservedAt ?? null),
  };

  const todayKey = sessionDay(observedAt);
  const todayClosedTrades = recentTrades.filter((trade) => sessionDay(trade.closedAt ?? trade.openedAt) === todayKey);
  const todayEntries = [...openTrades, ...recentTrades].filter((trade) => sessionDay(trade.openedAt) === todayKey);
  const guardrails = buildGuardrails(observer, todayEntries, previous?.guardrails, observedAt, rules);
  const progress = account.profitTarget && account.closedPnl > 0 ? Math.max(0, Math.min(100, (account.closedPnl / account.profitTarget) * 100)) : null;

  return {
    version: 1,
    account,
    activeGoal: {
      title: account.stage,
      status: account.connection === "OBSERVING" ? "ACTIVE" : "BLOCKED",
      progress,
      nextRightStep: account.connection === "OBSERVING"
        ? stageDirective(account)
        : "Connect the execution account read-only so Jarvis can observe fills, positions, P&L, drawdown and rule compliance without placing trades.",
    },
    openTrades,
    recentTrades,
    observer,
    guardrails,
    journalCount: recentTrades.length + openTrades.length,
    stagedSince,
    today: {
      trades: todayEntries.length,
      wins: todayClosedTrades.filter((trade) => (trade.realizedPnl ?? 0) > 0).length,
      losses: todayClosedTrades.filter((trade) => (trade.realizedPnl ?? 0) < 0).length,
      realizedPnl: Math.round(sumPnl(todayClosedTrades) * 100) / 100,
    },
    note: account.connection === "OBSERVING"
      ? "Observation mode only. Jarvis records and analyzes; order placement is disabled by design."
      : "Trading journal runtime is ready. A provider connection is still required for live observation.",
  };
}

function normalizeTrade(input: Partial<JournalTrade> & { symbol: string; side: "LONG" | "SHORT"; status: "OPEN" | "CLOSED" }, source: string, observedAt: string): JournalTrade {
  const externalId = nullableClean(input.externalId ?? null, 120);
  const stable = externalId || [input.symbol, input.side, input.openedAt ?? observedAt, input.entryPrice ?? "na", input.quantity ?? 0].join(":");
  return {
    id: input.id || stable,
    externalId,
    symbol: clean(input.symbol.toUpperCase(), 40),
    side: input.side,
    quantity: contractQuantity(input.quantity) ?? 0,
    status: input.status,
    entryPrice: safeNullable(input.entryPrice ?? null),
    exitPrice: safeNullable(input.exitPrice ?? null),
    stopPrice: safeNullable(input.stopPrice ?? null),
    targetPrice: safeNullable(input.targetPrice ?? null),
    openedAt: normalizeDate(input.openedAt) ?? observedAt,
    closedAt: input.status === "CLOSED" ? (normalizeDate(input.closedAt) ?? observedAt) : null,
    realizedPnl: safeNullable(input.realizedPnl ?? null),
    fees: safeNullable(input.fees ?? null),
    source: clean(input.source ?? source, 60),
    setup: nullableClean(input.setup ?? null, 120),
    htfBias: nullableClean(input.htfBias ?? null, 120),
    liquidityContext: nullableClean(input.liquidityContext ?? null, 180),
    zoneContext: nullableClean(input.zoneContext ?? null, 180),
    confirmation: nullableClean(input.confirmation ?? null, 180),
    followedRules: typeof input.followedRules === "boolean" ? input.followedRules : null,
    notes: nullableClean(input.notes ?? null, 500),
    initialStop: safeNullable(input.initialStop ?? null),
    initialTarget: safeNullable(input.initialTarget ?? null),
    maxQuantity: safeNullable(input.maxQuantity ?? null),
    mfePrice: safeNullable(input.mfePrice ?? null),
    maePrice: safeNullable(input.maePrice ?? null),
    preparedAt: normalizeDate(input.preparedAt ?? null),
    pnlSource: input.pnlSource === "BROKER" || input.pnlSource === "ESTIMATED" ? input.pnlSource : null,
    sessionDay: sessionDay(normalizeDate(input.openedAt) ?? observedAt),
  };
}

/** Merge a fresh observation of a trade with what Jarvis already knew about it. */
function mergeTrade(prior: JournalTrade | undefined, incoming: JournalTrade, stagedSince: string | null, pointOverrides: Record<string, number>): JournalTrade {
  if (!prior) {
    return {
      ...incoming,
      initialStop: incoming.initialStop ?? incoming.stopPrice,
      initialTarget: incoming.initialTarget ?? incoming.targetPrice,
      maxQuantity: incoming.maxQuantity ?? (incoming.quantity || null),
      preparedAt: incoming.preparedAt ?? (incoming.status === "OPEN" ? stagedSince : null),
    };
  }
  const closing = incoming.status === "CLOSED" && prior.status === "OPEN";
  const quantity = closing && !incoming.quantity ? prior.quantity : incoming.quantity;
  const merged: JournalTrade = {
    ...prior,
    ...incoming,
    quantity,
    entryPrice: incoming.entryPrice ?? prior.entryPrice,
    stopPrice: incoming.stopPrice ?? prior.stopPrice,
    targetPrice: incoming.targetPrice ?? prior.targetPrice,
    openedAt: prior.openedAt,
    initialStop: prior.initialStop ?? prior.stopPrice ?? incoming.stopPrice,
    initialTarget: prior.initialTarget ?? prior.targetPrice ?? incoming.targetPrice,
    maxQuantity: Math.max(prior.maxQuantity ?? prior.quantity ?? 0, quantity ?? 0) || null,
    mfePrice: prior.mfePrice ?? incoming.mfePrice ?? null,
    maePrice: prior.maePrice ?? incoming.maePrice ?? null,
    preparedAt: prior.preparedAt ?? incoming.preparedAt ?? null,
    sessionDay: prior.sessionDay ?? incoming.sessionDay,
  };
  if (merged.status === "CLOSED") {
    if (merged.realizedPnl != null) {
      merged.pnlSource = incoming.realizedPnl != null ? incoming.pnlSource : prior.pnlSource ?? null;
    } else {
      const estimate = estimatePnl({
        symbol: merged.symbol,
        side: merged.side,
        quantity: merged.quantity || merged.maxQuantity || null,
        entryPrice: merged.entryPrice,
        exitPrice: merged.exitPrice,
      }, pointOverrides);
      merged.realizedPnl = estimate;
      merged.pnlSource = estimate == null ? null : "ESTIMATED";
    }
  }
  return merged;
}

function normalizeObserver(
  input: Partial<TradingObserverState> | undefined,
  previous: TradingObserverState | undefined,
  observedAt: string | null,
): TradingObserverState {
  const rawStatus: TradingObserverStatus =
    input?.status === "FLAT" || input?.status === "PENDING" || input?.status === "OPEN" || input?.status === "UNKNOWN"
      ? input.status
      : previous?.status ?? "UNKNOWN";

  const side =
    input?.side === "LONG" || input?.side === "SHORT"
      ? input.side
      : input?.side === null
        ? null
        : previous?.side ?? null;

  const orderType =
    input?.orderType === "LIMIT" || input?.orderType === "STOP" || input?.orderType === "MARKET"
      ? input.orderType
      : input?.orderType === null
        ? null
        : previous?.orderType ?? null;

  const symbol = normalizeObserverSymbol(input?.symbol === null ? null : nullableClean(input?.symbol ?? previous?.symbol ?? null, 40));
  const rawIntent: TradingIntentState =
    input?.intentState === "NONE" || input?.intentState === "PREPARING" || input?.intentState === "ORDER_WORKING" || input?.intentState === "POSITION_OPEN" || input?.intentState === "UNKNOWN"
      ? input.intentState
      : previous?.intentState ?? "UNKNOWN";
  const stamp = normalizeDate(input?.observedAt ?? observedAt ?? null);
  const readAt = normalizeDate(input?.positionObservedAt ?? stamp);
  const closeAt = normalizeDate(input?.positionClosedAt);
  const closedMatches = rawStatus === "FLAT" && previous?.status === "OPEN" && previous.positionId && input?.closedPositionId === previous.positionId
    && input?.positionDeviceId === previous.positionDeviceId && closeAt && Date.parse(closeAt) >= Date.parse(previous.positionOpenedAt ?? "")
    && (input.closureEvidence === "POSITIONS_EMPTY" || input.closureEvidence === "OPPOSITE_POSITION_CONFIRMED");
  if (previous && input?.closedPositionId && !closedMatches) return previous;
  if (previous && input?.positionId && (
    input.positionId === previous.closedPositionId ||
    (previous.positionClosedAt && Date.parse(input.positionOpenedAt ?? "") <= Date.parse(previous.positionClosedAt)) ||
    (previous.positionId && input.positionId === previous.positionId && input.positionDeviceId !== previous.positionDeviceId)
  )) return previous;
  if (previous?.status === "OPEN" && previous.positionId && !closedMatches &&
    (input?.positionId !== previous.positionId || rawStatus !== "OPEN" || symbol !== previous.symbol || side !== previous.side
      || (previous.positionContract && input?.positionContract && previous.positionContract !== input.positionContract))) {
    return { ...previous, positionHeld: true, readingIssue: "Waiting for evidence about the confirmed desktop position." };
  }
  if (previous?.status === "OPEN" && input && (
    (rawStatus !== "OPEN" && rawStatus !== "FLAT")
    || (rawStatus === "FLAT" && input.observationSource === "CLOUD_VISION")
    || (rawStatus === "OPEN" && (!symbol || !side || (input.observationSource === "CLOUD_VISION"
      && (symbol !== previous.symbol || side !== previous.side))))
  )) {
    return { ...previous, positionHeld: true, stopPrice: null, targetPrice: null, targets: null,
      sizeCandidate: null, readingIssue: "Holding the last confirmed position while screen evidence is unclear." };
  }
  // Confirmed-fill boundary: one OPEN read (from any source) is held until a second coherent read confirms it.
  const gate = gateOpenRead({ status: rawStatus, intentState: rawIntent, symbol, side }, previous, readAt);
  const identified = rawStatus === "OPEN" && input?.positionId && input.positionDeviceId
    && normalizeDate(input.positionOpenedAt) && symbol && side
    && (contractQuantity(input.quantity) != null || previous?.positionId === input.positionId);
  const gated = identified ? { status: "OPEN" as const, intentState: "POSITION_OPEN" as const, openCandidate: null } : gate;
  const status = gated.status;
  const sameIdentity = previous?.symbol === symbol && previous?.side === side
    && (previous?.status === rawStatus || (previous?.status === "OPEN" && status === "OPEN"));
  const sameOpen = sameIdentity && previous?.status === "OPEN" && status === "OPEN";
  const incomingQuantity = contractQuantity(input?.quantity);
  const size = sameOpen
    ? confirmPositionSize(previous.quantity, incomingQuantity, input?.positionHeld ? null : readAt, previous.sizeCandidate ?? null)
    : { quantity: incomingQuantity, candidate: null };
  const quantity = input ? size.quantity : contractQuantity(previous?.quantity);
  const marketPrice = executionPrice(symbol, input?.currentPrice);
  const reportedPnl = safeNullable(input?.openPnl ?? null);
  const source = input?.observationSource ?? "REPORTED";
  const reading = (value: number | null, at: string | null | undefined, from: ObservationSource | undefined): ObservedMetric | null => {
    const fieldAt = normalizeDate(at === undefined ? stamp : at);
    if (value == null || (fieldAt && stamp && Date.parse(fieldAt) > Date.parse(stamp))) return null;
    return { value, at: fieldAt, source: from ?? source };
  };
  const previousReading = (value: number | null | undefined, at: string | null | undefined, from: ObservationSource | undefined): ObservedMetric | null =>
    sameIdentity && value != null ? { value, at: at ?? null, source: from ?? "REPORTED" } : null;
  const price = latestObservedMetric(previousReading(executionPrice(symbol, previous?.currentPrice), previous?.currentPriceAt, previous?.currentPriceSource),
    reading(marketPrice, input?.currentPriceAt, input?.currentPriceSource));
  const pnl = latestObservedMetric(previousReading(contractQuantity(previous?.quantity) === quantity ? previous?.openPnl : null,
    previous?.openPnlAt, previous?.openPnlSource),
    reading(rawStatus === "OPEN" && incomingQuantity != null && incomingQuantity === quantity ? reportedPnl : null,
      input?.openPnlAt, input?.openPnlSource));
  const entry = executionPrice(symbol, input?.entryPrice, rawStatus === "OPEN" ? quantity : null);
  const initialQuantity = contractQuantity(input?.initialQuantity) ?? (sameOpen ? previous.initialQuantity : null) ?? quantity;
  const initialEntry = executionPrice(symbol, input?.initialEntry, initialQuantity)
    ?? (sameOpen ? previous.initialEntry : null) ?? entry;
  const initialStop = executionPrice(symbol, input?.initialStop)
    ?? (sameOpen ? previous.initialStop ?? null : executionPrice(symbol, input?.stopPrice));
  const initialTarget = executionPrice(symbol, input?.initialTarget)
    ?? (sameOpen ? previous.initialTarget ?? null : executionPrice(symbol, input?.targetPrice));
  const targetList = (targets: ExecutionTarget[] | null | undefined) => Array.isArray(targets)
    ? targets.every((target) => target && contractQuantity(target.quantity) != null && executionPrice(symbol, target.price) != null) ? targets : []
    : null;
  const initialTargets = targetList(input?.initialTargets)
    ?? (sameOpen ? previous.initialTargets : targetList(input?.targets)) ?? null;

  return {
    status,
    symbol,
    side,
    quantity,
    orderType,
    entryPrice: sameOpen && (incomingQuantity !== quantity || (quantity === previous.quantity && entry == null))
      ? previous.entryPrice : entry,
    currentPrice: price?.value ?? null,
    currentPriceAt: price?.at ?? null,
    currentPriceSource: price?.source,
    stopPrice: executionPrice(symbol, input?.stopPrice),
    targetPrice: executionPrice(symbol, input?.targetPrice),
    riskUsd: input?.riskUsd === null ? null : safeNullable(input?.riskUsd ?? previous?.riskUsd ?? null),
    rewardUsd: input?.rewardUsd === null ? null : safeNullable(input?.rewardUsd ?? previous?.rewardUsd ?? null),
    openPnl: pnl?.value ?? null,
    openPnlAt: pnl?.at ?? null,
    openPnlSource: pnl?.source,
    initialStop, initialTarget, initialTargets, initialEntry, initialQuantity,
    targets: incomingQuantity === quantity ? targetList(input?.targets) : [],
    positionHeld: input?.positionHeld,
    positionObservedAt: readAt,
    positionId: identified ? input.positionId : null,
    positionOpenedAt: identified ? normalizeDate(input.positionOpenedAt) : null,
    positionDeviceId: identified ? input.positionDeviceId : previous?.positionDeviceId,
    positionContract: identified ? input.positionContract ?? (sameOpen ? previous?.positionContract : null) : null,
    protectiveOrders: identified ? input.protectiveOrders ?? [] : [],
    closedPositionId: closedMatches ? input.closedPositionId : previous?.closedPositionId,
    positionClosedAt: closedMatches ? closeAt : previous?.positionClosedAt,
    closureEvidence: closedMatches ? input.closureEvidence : previous?.closureEvidence,
    observationSource: source,
    sizeCandidate: size.candidate,
    confidence: Math.max(0, Math.min(1, safeNumber(input?.confidence ?? previous?.confidence ?? 0))),
    observedAt: normalizeDate(input?.observedAt ?? observedAt ?? previous?.observedAt ?? null),
    evidence: Array.isArray(input?.evidence)
      ? input.evidence.filter((x): x is string => typeof x === "string").slice(0, 8).map((x) => x.slice(0, 160))
      : previous?.evidence ?? [],
    intentState: gated.intentState,
    orderTicketVisible:
      typeof input?.orderTicketVisible === "boolean"
        ? input.orderTicketVisible
        : previous?.orderTicketVisible ?? false,
    readingIssue: input?.readingIssue === undefined ? previous?.readingIssue ?? null : nullableClean(input.readingIssue, 200),
    detailsObservedAt: normalizeDate(input?.detailsObservedAt ?? input?.observedAt ?? observedAt ?? null),
    filledAt: identified ? normalizeDate(input.positionOpenedAt) : nextFilledAt(previous, status, readAt),
    openCandidate: gated.openCandidate,
  };
}

/**
 * Record which ticket the risk chip was read on, and when. A chip read in this observation
 * is stamped with this reading; a re-sent reading keeps its original stamp; a value carried
 * from before keeps the old stamp and ticket, so it stops counting once the ticket changes
 * or the stamp ages out (review finding, release 3).
 */
function bindChartChip(
  next: TradingObserverState,
  input: TradingObservationInput["observer"],
  prior: TradingObserverState | undefined,
): TradingObserverState {
  if (next.riskUsd == null) return { ...next, riskUsdAt: null, riskUsdKey: null };
  // The ticket ended (flat, or no order on screen): its chip is gone with it and can never
  // price a later ticket, even one with identical terms. An open position keeps the value
  // for display only; with no binding it never counts as planned-risk evidence.
  // FLAT with a draft or working order visible (PREPARING / ORDER_WORKING) is still a ticket.
  const ticketOnScreen = next.intentState === "PREPARING" || next.intentState === "ORDER_WORKING" || next.status === "PENDING";
  if (!ticketOnScreen && (next.status === "FLAT" || next.intentState === "NONE")) return { ...next, riskUsd: null, riskUsdAt: null, riskUsdKey: null };
  if (next.status === "OPEN") return { ...next, riskUsdAt: null, riskUsdKey: null };
  if (input && typeof input.riskUsdAt === "string") return { ...next, riskUsdAt: input.riskUsdAt, riskUsdKey: input.riskUsdKey ?? null };
  if (input && typeof input.riskUsd === "number") return { ...next, riskUsdAt: next.observedAt, riskUsdKey: draftKey(next) };
  return { ...next, riskUsdAt: prior?.riskUsdAt ?? null, riskUsdKey: prior?.riskUsdKey ?? null };
}

function buildGuardrails(
  observer: TradingObserverState,
  todayEntries: JournalTrade[],
  previous: TradingGuardrailState | undefined,
  observedAt: string,
  rules = cachedTradingRules(),
): TradingGuardrailState {
  const maxTradesPerDay = rules.maxTradesPerDay;
  const riskTargetDollars = rules.riskTargetDollars;
  const todayTradeCount = todayEntries.length;
  const remainingTrades = Math.max(0, maxTradesPerDay - todayTradeCount);
  const targets = observer.targets ?? (observer.targetPrice != null && observer.quantity != null
    ? [{ price: observer.targetPrice, quantity: observer.quantity }] : null);
  const activeStops = observer.protectiveOrders?.filter((order) => order.role === "STOP" && order.status === "VISIBLE") ?? [];
  const splitProtection = activeStops.length > 1 || (activeStops.length === 1 && activeStops[0].quantity != null
    && activeStops[0].quantity !== observer.quantity);
  const financialInput = {
    ...observer,
    marketPrice: observer.currentPriceAt ? observer.currentPrice : null,
    stopPrice: splitProtection ? null : observer.stopPrice,
    initialStop: observer.status === "OPEN" ? observer.initialStop : observer.stopPrice,
    initialTargets: observer.status === "OPEN"
      ? observer.initialTargets ?? (observer.initialTarget != null && observer.initialQuantity != null
        ? [{ price: observer.initialTarget, quantity: observer.initialQuantity }] : null)
      : targets,
    targets,
  };
  const calculated = positionFinancials(financialInput, rules.pointValues);
  // One definition of a working order, shared with the PENDING_ORDER phase.
  const working = observer.status === "PENDING" || observer.intentState === "ORDER_WORKING";
  const preparing = observer.intentState === "PREPARING" || working;
  // The chart chip can flag unresolved identity. It cannot set a risk amount or select the instrument.
  const chartRisk = preparing && observer.status !== "OPEN" && chipUsable(observer, observedAt) ? observer.riskUsd : null;
  const chipCheck = chartRisk == null ? null : reconcileRisk({
    symbol: observer.symbol, quantity: observer.quantity, entryPrice: observer.entryPrice, stopPrice: observer.stopPrice,
    chartRisk, estimatedRisk: calculated.initialRisk,
    pointValueOf: (symbol) => pointValue(symbol, rules.pointValues),
  });
  const ticketKey = preparing ? draftKey(observer) : null;
  const instrumentUnverified = ticketKey != null && (!executionInstrument(observer.symbol) || !!chipCheck?.mismatch?.likelySymbol
    || (previous?.unverifiedTicketKey === ticketKey && !(chipCheck?.source === "CHART" && !chipCheck.mismatch && calculated.initialRisk != null)));
  const financials = instrumentUnverified ? positionFinancials({ ...financialInput, symbol: null }) : calculated;
  const plannedRisk = financials.initialRisk;
  const plannedRiskSource = plannedRisk == null ? null : "ESTIMATED" as const;
  const plannedReward = financials.combinedTargetReward;
  // The timer runs on the observer's own reading time, so a re-sent old reading adds nothing.
  const draft = preparing && !working ? trackDraft(previous?.draft, ticketKey, observer.observedAt) : null;
  const alertReady = preparing && riskAlertReady({ working, draft, readAt: observer.observedAt, at: observedAt });
  let activeAlert: TradingRuleAlert | null = null;

  if (preparing && todayTradeCount >= maxTradesPerDay && readingFresh(observer.observedAt, observedAt)) {
    activeAlert = {
      id: `${sessionDay(observedAt)}:TRADE_COUNT:${todayTradeCount + 1}`,
      rule: "TRADE_COUNT",
      severity: "VIOLATION",
      title: "TRADE LIMIT",
      message: `${todayTradeCount}/${maxTradesPerDay} trades already used today. This setup would exceed your daily trade rule.`,
      observedAt,
      symbol: observer.symbol,
      side: observer.side,
      tradeNumber: todayTradeCount + 1,
      plannedRisk,
    };
  } else if (alertReady && instrumentUnverified) {
    activeAlert = {
      id: `${sessionDay(observedAt)}:INSTRUMENT_UNVERIFIED:${ticketKey}`,
      rule: "INSTRUMENT_UNVERIFIED",
      severity: "WARNING",
      title: "RISK UNVERIFIED",
      message: "Verify the contract on the trading platform. Planned risk is unavailable until the instrument is confirmed.",
      observedAt,
      symbol: observer.symbol,
      side: observer.side,
      tradeNumber: todayTradeCount + 1,
      plannedRisk: null,
    };
  } else if (alertReady && plannedRisk != null && plannedRisk > riskTargetDollars) {
    activeAlert = {
      id: `${sessionDay(observedAt)}:RISK_LIMIT:${Math.round(plannedRisk)}`,
      rule: "RISK_LIMIT",
      severity: "WARNING",
      title: "RISK LIMIT",
      message: `Planned risk is about ${Math.round(plannedRisk)} (entry to stop x contracts x ${observer.symbol ?? "the symbol"} point value). Your current risk target is ${riskTargetDollars}.`,
      observedAt,
      symbol: observer.symbol,
      side: observer.side,
      tradeNumber: todayTradeCount + 1,
      plannedRisk,
    };
  }

  const previousEvents = (previous?.eventsToday ?? []).filter((event) => sessionDay(event.observedAt) === sessionDay(observedAt));
  const eventsToday = [...previousEvents];
  if (activeAlert && !eventsToday.some((event) => event.id === activeAlert!.id)) eventsToday.push(activeAlert);

  return {
    rules: { maxTradesPerDay, riskTargetDollars },
    todayTradeCount,
    remainingTrades,
    plannedRisk,
    plannedReward,
    plannedRiskSource,
    riskMismatch: chipCheck?.mismatch ?? null,
    instrumentUnverified,
    unverifiedTicketKey: instrumentUnverified ? ticketKey : null,
    draft,
    financials,
    activeAlert,
    eventsToday: eventsToday.slice(-50),
  };
}

function summarizeObserverState(observer: TradingObserverState) {
  const symbol = observer.symbol ?? "Market";
  if (observer.status === "PENDING") {
    return `${symbol} pending ${observer.side ?? "order"}${observer.quantity == null ? "" : ` · ${observer.quantity}`}${observer.entryPrice == null ? "" : ` @ ${displayNumber(observer.entryPrice)}`}`;
  }
  if (observer.status === "OPEN") {
    return `${symbol} ${observer.side ?? "position"} open${observer.quantity == null ? "" : ` · ${observer.quantity}`}${observer.entryPrice == null ? "" : ` @ ${displayNumber(observer.entryPrice)}`}`;
  }
  if (observer.status === "FLAT") return `${symbol} flat · no live position detected.`;
  return `${symbol} observer state unknown · waiting for clearer evidence.`;
}

function normalizeObserverSymbol(value: string | null) {
  if (!value) return null;
  const symbol = value.trim().toUpperCase();
  const reserved = new Set(["CLASS", "BUTTON", "GROUP", "TEXT", "ORDER", "ORDERS", "POSITION", "POSITIONS", "BUY", "SELL", "UNKNOWN"]);
  if (!symbol || reserved.has(symbol)) return null;
  return symbol.slice(0, 40);
}

function changedNumber(before: number | null, after: number | null) {
  if (before == null && after == null) return false;
  if (before == null || after == null) return true;
  return Math.abs(before - after) > 0.000001;
}

function displayNumber(value: number | null) {
  return value == null ? "—" : value.toLocaleString("en-US", { maximumFractionDigits: 4 });
}

function stageDirective(account: TradingAccountState) {
  if (account.stage === "PASS CURRENT ACCOUNT") return "Protect the account first. Jarvis should learn the setups you actually take, enforce prop rules, and optimize for passing without forcing trades.";
  if (account.stage === "FIRST PAYOUT") return "Preserve the funded account and build payout eligibility without violating consistency or drawdown rules.";
  if (account.stage === "REPEAT PAYOUTS") return "Prioritize repeatable execution and payout consistency over isolated high-P&L days.";
  return "Scale funded capital only after the journal shows repeatable expectancy, rule compliance and controlled drawdown.";
}

function sortNewest(a: JournalTrade, b: JournalTrade) { return Date.parse(b.closedAt ?? b.openedAt) - Date.parse(a.closedAt ?? a.openedAt); }
function sumPnl(trades: JournalTrade[]) { return trades.reduce((sum, trade) => sum + (trade.realizedPnl ?? 0), 0); }
function safeNumber(value: number) { return Number.isFinite(value) ? value : 0; }
function safeNullable(value: number | null) { return typeof value === "number" && Number.isFinite(value) ? value : null; }
function clean(value: string, max: number) { return String(value ?? "").trim().slice(0, max) || "UNKNOWN"; }
function nullableClean(value: string | null, max: number) { const v = typeof value === "string" ? value.trim().slice(0, max) : ""; return v || null; }
function normalizeDate(value: string | null | undefined) { return value && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : null; }
function signedMoney(value: number) { return `${value >= 0 ? "+" : "-"}${Math.abs(value).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`; }
