/**
 * CME futures session helpers.
 *
 * The CME Globex trading day for equity-index futures opens at 18:00 New York
 * time and belongs to the NEXT calendar date. Counting trades by UTC midnight
 * splits a single New York evening across two "days".
 */

const NY_TZ = "America/New_York";
const SESSION_ROLL_HOUR = 18;

function nyParts(at: Date) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: NY_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(at);
  const get = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? "0");
  return { year: get("year"), month: get("month"), day: get("day"), hour: get("hour") % 24, minute: get("minute") };
}

/** Returns the CME session date (YYYY-MM-DD) a timestamp belongs to. */
export function sessionDay(value: string | number | Date): string {
  const at = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(at.getTime())) return new Date().toISOString().slice(0, 10);
  const { year, month, day, hour } = nyParts(at);
  const base = Date.UTC(year, month - 1, day);
  const shifted = hour >= SESSION_ROLL_HOUR ? base + 86_400_000 : base;
  let date = new Date(shifted);
  // Saturday/Sunday evenings roll into Monday's session.
  const weekday = date.getUTCDay();
  if (weekday === 6) date = new Date(shifted + 2 * 86_400_000);
  if (weekday === 0) date = new Date(shifted + 86_400_000);
  return date.toISOString().slice(0, 10);
}

/** Minutes since midnight in New York, for session-of-day features. */
export function nyMinuteOfDay(value: string | number | Date): number {
  const at = value instanceof Date ? value : new Date(value);
  const { hour, minute } = nyParts(at);
  return hour * 60 + minute;
}

/** Dollar value of a one-point move for one contract. */
const POINT_VALUES: Array<[RegExp, number]> = [
  [/^MNQ/, 2],
  [/^NQ/, 20],
  [/^MES/, 5],
  [/^ES/, 50],
  [/^MYM/, 0.5],
  [/^YM/, 5],
  [/^M2K/, 5],
  [/^RTY/, 50],
  [/^MCL/, 100],
  [/^CL/, 1000],
  [/^MGC/, 10],
  [/^GC/, 100],
];

export function pointValue(symbol: string | null | undefined, overrides?: Record<string, number>): number | null {
  if (!symbol) return null;
  const root = symbol.toUpperCase().replace(/^[A-Z0-9_]+:/, "").replace(/[^A-Z0-9]/g, "");
  if (overrides) {
    for (const [prefix, value] of Object.entries(overrides)) {
      if (root.startsWith(prefix.toUpperCase()) && Number.isFinite(value)) return value;
    }
  }
  for (const [pattern, value] of POINT_VALUES) {
    if (pattern.test(root)) return value;
  }
  return null;
}

export function estimatePnl(input: {
  symbol: string | null;
  side: "LONG" | "SHORT" | null;
  quantity: number | null;
  entryPrice: number | null;
  exitPrice: number | null;
}, overrides?: Record<string, number>): number | null {
  return positionFinancials({ ...input, marketPrice: input.exitPrice }, overrides).unrealizedGross;
}

const FUTURES_TICK: Record<string, number> = {
  MNQ: 0.25, NQ: 0.25, MES: 0.25, ES: 0.25, MYM: 1, YM: 1,
  M2K: 0.1, RTY: 0.1, MCL: 0.01, CL: 0.01, MGC: 0.1, GC: 0.1,
};

export function executionInstrument(value: string | null | undefined): string | null {
  const match = value?.trim().toUpperCase().match(/^(?:[A-Z0-9_]+:)?(MNQ|NQ|MES|ES|MYM|YM|M2K|RTY|MCL|CL|MGC|GC)(?:[FGHJKMNQUVXZ]\d{1,4}|[12]!)?$/);
  return match?.[1] ?? null;
}

/** Existing reader range. This is an observation sanity bound, never a broker limit. */
export function contractQuantity(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 1000 ? value : null;
}

export function executionPrice(symbol: string | null, value: unknown, averageQuantity?: number | null): number | null {
  const instrument = executionInstrument(symbol);
  if (!instrument || typeof value !== "number" || !Number.isFinite(value)
    || Math.abs(value) > 1_000_000 || (value <= 0 && instrument !== "CL" && instrument !== "MCL")) return null;
  const tick = FUTURES_TICK[instrument];
  // A displayed average of multiple fills may be between ticks and rounded to cents.
  const size = contractQuantity(averageQuantity) ?? 1;
  const increment = tick / size;
  const tolerance = size > 1 ? 0.005000001 : 0.00000001;
  return Math.abs(value - Math.round(value / increment) * increment) <= tolerance ? value : null;
}

export type ExecutionTarget = { price: number; quantity: number };
export type ObservationSource = "SCREEN_OCR" | "SCREEN_ACCESSIBILITY" | "CLOUD_VISION" | "REPORTED";
export type ObservedMetric = { value: number; at: string | null; source: ObservationSource };
export const MARKET_OBSERVATION_FRESH_MS = 5_000;

export function latestObservedMetric(previous: ObservedMetric | null, incoming: ObservedMetric | null): ObservedMetric | null {
  if (!incoming) return previous;
  if (!previous) return incoming;
  const oldAt = Date.parse(previous.at ?? "");
  const newAt = Date.parse(incoming.at ?? "");
  if (!Number.isFinite(newAt) || (Number.isFinite(oldAt) && newAt <= oldAt)) return previous;
  if (incoming.source === "CLOUD_VISION" && previous.source === "SCREEN_OCR"
    && newAt - oldAt < MARKET_OBSERVATION_FRESH_MS) return previous;
  return incoming;
}

export type SizeCandidate = { quantity: number; at: string };

export function confirmPositionSize(previous: number | null, read: number | null, at: string | null, candidate: SizeCandidate | null) {
  const quantity = contractQuantity(read);
  const previousQuantity = contractQuantity(previous);
  if (previousQuantity == null || quantity === previousQuantity) return { quantity, candidate: null };
  if (!quantity || !at) return { quantity: previousQuantity, candidate: null };
  if (candidate?.quantity === quantity) {
    const elapsed = Date.parse(at) - Date.parse(candidate.at);
    if (elapsed > 0 && elapsed <= MARKET_OBSERVATION_FRESH_MS) return { quantity, candidate: null };
    if (elapsed <= 0) return { quantity: previousQuantity, candidate };
  }
  return { quantity: previousQuantity, candidate: { quantity, at } };
}

export function positionFinancials(input: {
  symbol: string | null;
  side: "LONG" | "SHORT" | null;
  quantity: number | null;
  entryPrice: number | null;
  marketPrice?: number | null;
  initialStop?: number | null;
  initialEntry?: number | null;
  initialQuantity?: number | null;
  initialTargets?: readonly ExecutionTarget[] | null;
  stopPrice?: number | null;
  targets?: readonly ExecutionTarget[] | null;
}, overrides?: Record<string, number>) {
  const symbol = executionInstrument(input.symbol);
  const value = symbol ? pointValue(symbol, overrides) : null;
  const quantity = contractQuantity(input.quantity);
  const entry = executionPrice(symbol, input.entryPrice, quantity);
  const direction = input.side === "LONG" ? 1 : input.side === "SHORT" ? -1 : null;
  const valid = value != null && value > 0 && value <= 1_000_000 && quantity != null && entry != null && direction != null;
  const round = (amount: number) => Math.round(amount * 100) / 100;
  const market = executionPrice(symbol, input.marketPrice);
  const stop = executionPrice(symbol, input.stopPrice);
  const gross = (price: number | null, size: number | null, base = entry) =>
    valid && price != null && size != null && base != null ? (price - base) * direction * value * size : null;
  const money = (amount: number | null) => amount == null ? null : round(amount);
  const unrealizedGross = gross(market, quantity);
  const originalSize = contractQuantity(input.initialQuantity) ?? quantity;
  const originalEntry = input.initialEntry == null ? entry : executionPrice(symbol, input.initialEntry, originalSize);
  const initialOutcome = gross(executionPrice(symbol, input.initialStop), originalSize, originalEntry);
  const stopOutcome = gross(stop, quantity);
  const marketToStop = gross(stop, quantity, market);
  const outcomes = (targets: readonly ExecutionTarget[] | null | undefined, size: number | null, basis: number | null) =>
    targets?.length && targets.every((target) => contractQuantity(target.quantity) != null)
      && targets.reduce((total, target) => total + target.quantity, 0) <= (size ?? 0)
      ? targets.map((target) => gross(executionPrice(symbol, target.price), target.quantity, basis)) : null;
  const total = (amounts: (number | null)[] | null) => amounts?.every((amount) => amount != null)
    ? amounts.reduce((sum, amount) => sum + amount, 0) : null;
  const targetOutcomes = outcomes(input.targets, quantity, entry);
  const totalTarget = total(targetOutcomes);
  const initialTargets = input.initialTargets === undefined && originalSize === quantity ? input.targets : input.initialTargets;
  const initialReward = total(outcomes(initialTargets, originalSize, originalEntry));
  const initialRisk = initialOutcome == null ? null : money(Math.max(0, -initialOutcome));
  return {
    unrealizedGross: money(unrealizedGross),
    initialRisk,
    stopOutcome: money(stopOutcome),
    marketToStopDownside: market == null || marketToStop == null ? null : money(Math.max(0, -marketToStop)),
    protectedProfit: stopOutcome == null ? null : money(Math.max(0, stopOutcome)),
    targetOutcomes: targetOutcomes?.map(money) ?? null,
    combinedTargetReward: money(totalTarget),
    initialRewardToRisk: initialRisk && initialReward != null ? initialReward / initialRisk : null,
  };
}
