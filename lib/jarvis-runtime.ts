import { getCache } from "./runtime-cache";
import type { JarvisGovernancePolicy } from "./jarvis-core-policy";
import { createClient } from "@supabase/supabase-js";
import { durableRead, durableWrite, supabaseServerKey, supabaseServerUrl } from "./jarvis-db";

export type RuntimeDomain = "TRADING" | "FINANCE" | "SENTRYOPS" | "LIFE" | "CORE";

export type RuntimeEvent = {
  id: string;
  type: string;
  domain: RuntimeDomain;
  source: string;
  importance: "BACKGROUND" | "NORMAL" | "IMPORTANT" | "TIME_SENSITIVE" | "CRITICAL";
  occurredAt: string;
  receivedAt: string;
  summary: string;
};

export type ResearchOpportunity = {
  title: string;
  whyItMatters: string;
  evidence: string;
  priority: "LOW" | "MEDIUM" | "HIGH";
};

export type JarvisPulse = {
  id: string;
  ranAt: string;
  status: "OK" | "DEGRADED" | "ERROR";
  lane: "SENTRYOPS_RESEARCH" | "CORE_HEARTBEAT";
  summary: string;
  opportunities: ResearchOpportunity[];
  nextMove: {
    title: string;
    reason: string;
    domain: RuntimeDomain;
  };
  sourceCount: number;
};

/**
 * The AI workforce is three agents:
 * - TRADING_OBSERVER watches how Dwight trades and refines/backtests the arrow indicator.
 * - DEAL_FINDER finds fix-and-flip deals that match Dwight's criteria (Real Estate domain).
 * - SUPERVISOR keeps both in check: verifies their evidence, runs system checks, reports.
 */
export const AGENT_IDS = ["SUPERVISOR", "TRADING_OBSERVER", "DEAL_FINDER"] as const;
export type AgentId = (typeof AGENT_IDS)[number];
export function isAgentId(value: unknown): value is AgentId {
  return typeof value === "string" && (AGENT_IDS as readonly string[]).includes(value);
}

export type AgentRunStatus = "IDLE" | "RUNNING" | "DONE" | "BLOCKED" | "ERROR";

export type AgentPermission =
  | "READ"
  | "ANALYZE"
  | "WRITE_INTERNAL"
  | "EXTERNAL_LOW_RISK"
  | "REQUIRES_APPROVAL";

export type AgentState = {
  id: AgentId;
  domain: RuntimeDomain;
  status: AgentRunStatus;
  permissionCeiling: AgentPermission;
  lastRanAt: string | null;
  lastResult: string;
  currentWork: string;
  /** Supervisor only: real breakage found this cycle. */
  incidents?: string[];
  /** Supervisor only: things never configured (not failures). */
  setupNeeded?: string[];
};

export type AgentTaskStatus =
  | "CANCELLED"
  | "QUEUED"
  | "RUNNING"
  | "DONE"
  | "BLOCKED"
  | "FAILED"
  | "WAITING_APPROVAL";

export type AgentTaskPriority = "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";

export type WorkforceGovernanceDecision = {
  risk: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
  scope: "MAINTAIN" | "EXECUTE" | "EXPAND";
  action: "AUTO_PROCEED" | "USER_AUTHORIZED" | "WAIT_FOR_DWIGHT" | "BLOCKED";
  reason: string;
  evaluatedAt: string;
};

export type TruthState = "CLAIMED" | "OBSERVED" | "VERIFIED" | "DISPUTED";

export type TaskVerification = {
  state: TruthState;
  checkedBy: AgentId | null;
  checkedAt: string | null;
  rationale: string;
  evidenceCount: number;
  /** RECHECK: the Supervisor re-ran the measurement itself. HEURISTIC: labelled from the evidence alone. */
  method?: "RECHECK" | "HEURISTIC";
};

export type WorkforceWorldSignal = {
  domain: RuntimeDomain;
  status: "HEALTHY" | "DEGRADED" | "BLOCKED" | "UNKNOWN";
  truth: TruthState;
  summary: string;
  source: string;
  asOf: string;
};

export type WorkforceDecisionMemory = {
  id: string;
  at: string;
  owner: AgentId;
  decision: string;
  reason: string;
  expectedOutcome: string;
  evidence: string[];
  objectiveId: string | null;
};

export type WorkforceScenario = {
  id: string;
  title: string;
  trigger: string;
  impact: string;
  response: string;
  owner: AgentId;
  status: "WATCH" | "ACTIVE" | "RESOLVED";
};

export type WorkforceOpportunity = {
  id: string;
  title: string;
  domain: RuntimeDomain;
  priority: "LOW" | "MEDIUM" | "HIGH";
  status: "WATCH" | "VALIDATE" | "READY" | "REJECTED";
  whyItMatters: string;
  evidence: string;
  nextAction: string;
  updatedAt: string;
};

export type WorkforceMetrics = {
  verificationRate: number;
  autonomousCompletionRate: number;
  openLoops: number;
  staleOpenTasks: number;
  waitingOnDwight: number;
  closedLast24h: number;
  activeGaps: number;
  activeOpportunities: number;
};

export type AgentTask = {
  id: string;
  title: string;
  domain: RuntimeDomain;
  assignedTo: AgentId;
  status: AgentTaskStatus;
  priority: AgentTaskPriority;
  permissionRequired: AgentPermission;
  createdAt: string;
  updatedAt: string;
  objectiveId: string | null;
  source: string;
  result: string | null;
  evidence: string[];
  blockedReason: string | null;
  definitionOfDone?: string;
  governance?: WorkforceGovernanceDecision;
  verification?: TaskVerification;
  /** Set when another agent created this task: who handed it off, why, and what is expected back. */
  handoff?: TaskHandoff;
};

export type TaskHandoff = {
  fromAgent: AgentId;
  fromTaskId: string;
  why: string;
  expectedOutput: string;
  /** 1 = handed off by an agent working on Dwight's or the cycle's task; capped to stop runaway chains. */
  depth: number;
  createdAt: string;
};

export type WorkforceGap = {
  id: string;
  title: string;
  risk: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
  owner: AgentId;
  status: "ACTIVE" | "PLANNED" | "RESOLVED";
  definitionOfDone: string;
  source: string;
  updatedAt: string;
};

export type WorkforceOperatingSystem = {
  doctrine: string[];
  gaps: WorkforceGap[];
  boringQueue: string[];
  governance?: JarvisGovernancePolicy;
  truth: {
    verified: number;
    observed: number;
    claimed: number;
    disputed: number;
    verificationRate: number;
    recent: Array<{
      taskId: string;
      title: string;
      state: TruthState;
      checkedBy: AgentId | null;
      rationale: string;
      evidenceCount: number;
      updatedAt: string;
    }>;
  };
  worldState: {
    asOf: string;
    mission: string;
    domains: WorkforceWorldSignal[];
  };
  decisionMemory: WorkforceDecisionMemory[];
  scenarios: WorkforceScenario[];
  opportunities: WorkforceOpportunity[];
  metrics: WorkforceMetrics;
  capitalDesk: {
    asOf: string;
    mode: "CONTROLLED_AGGRESSION";
    liquidity: number;
    personalDebt: number;
    currentStage: string;
    constraint: string;
    nextMove: string;
  };
  continuity: {
    unattendedReady: boolean;
    blockingReasons: string[];
    last7Days: {
      closed: number;
      failed: number;
      verified: number;
      autonomous: number;
      escalations: number;
    };
    executiveExceptions: Array<{
      type: "APPROVAL" | "CRITICAL_GAP" | "FAILED_WORK" | "STALE_WORK";
      title: string;
      owner: AgentId;
      reason: string;
    }>;
    whileAwayBrief: string;
  };
  chiefOfStaff: {
    meaningfulTasks: number;
    blockedTasks: number;
    killCandidates: number;
    waitingOnDwight: number;
    highestLeverage: string;
    whatAvoiding: string;
  };
  execution: {
    expansionGate: boolean;
    currentFocus: string;
    nextAction: string;
  };
};

export type WorkforceObjective = {
  id: string;
  title: string;
  domain: RuntimeDomain;
  createdAt: string;
  updatedAt: string;
  status: "ACTIVE" | "BLOCKED" | "DONE" | "PAUSED";
  successDefinition: string;
  currentFocus: string;
  requiresApprovalForExternalActions: boolean;
};

export type WorkforceState = {
  version: 1;
  cycleId: string | null;
  lastCycleAt: string | null;
  status: "STARTING" | "ACTIVE" | "DEGRADED";
  agents: AgentState[];
  objectives: WorkforceObjective[];
  tasks?: AgentTask[];
  autonomy?: {
    enabled: boolean;
    runId: string | null;
    startedAt: string | null;
    cadenceMinutes: number;
    loopToken?: string | null;
  };
  executiveSummary: string;
  operatingSystem?: WorkforceOperatingSystem;
};

export type FinanceAccountState = {
  key: string;
  institution: string;
  name: string;
  type: "depository" | "investment" | "credit" | "loan";
  subtype: string | null;
  ownership: "PERSONAL" | "BUSINESS" | "AUTHORIZED_USER";
  role: string;
  current: number;
  available: number | null;
  limit: number | null;
  balanceUpdatedAt?: string | null;
  balanceAsOf?: string | null;
  balanceFreshness?: string;
  /** Where this account's numbers came from: PLAID (pulled), MANUAL (Dwight's screenshot/entry), SNAPSHOT (old import). */
  dataSource?: "PLAID" | "MANUAL" | "SNAPSHOT" | "REPORT";
  /** Last four digits only; full numbers are never stored. */
  last4?: string | null;
  /** Issuer status shown on the account, e.g. RESTRICTED. */
  status?: string | null;
  note?: string | null;
};

export type FinanceLiabilityState = {
  accountKey: string;
  apr: number | null;
  minimum: number | null;
  due: string | null;
  statementDate?: string | null;
  lastPaymentDate?: string | null;
  isOverdue?: boolean;
  /** Past-due amount as reported (e.g. by the credit bureau); confirm with the issuer before paying. */
  pastDue?: number | null;
  note?: string | null;
};

export type FinanceGoalState = {
  name: string;
  state: "RED" | "YELLOW" | "GREEN" | "SETUP";
  progress: number | null;
  current: string;
  target: string;
  blocker: string;
};

export type FinanceRuntimeState = {
  version: 1;
  mode: "SYNCED_SNAPSHOT" | "DIRECT";
  source: string;
  asOf: string;
  connectionCount: number;
  accountCount: number;
  transactionHistory: string;
  recurringHistory: string;
  accounts: FinanceAccountState[];
  liabilities: FinanceLiabilityState[];
  metrics: {
    personalNetWorth: number;
    providerNetWorth: number;
    liquidity: number;
    investmentValue: number;
    personalDebt: number;
    authorizedUserBalance: number;
  };
  currentStage: string;
  nextStage: string;
  goals: FinanceGoalState[];
  note: string;
};

const LATEST_PULSE_KEY = "jarvis:runtime:latest-pulse:v1";
const RECENT_EVENTS_KEY = "jarvis:runtime:recent-events:v1";
const LAST_PULSE_AT_KEY = "jarvis:runtime:last-pulse-at:v1";
const WORKFORCE_STATE_KEY = "jarvis:runtime:workforce:v1";
const WORKFORCE_SNAPSHOT_KEY = "runtime.workforce.v2";
const SUPABASE_FALLBACK_URL = "https://cubkgxdhkehmzczbvczy.supabase.co";
const FINANCE_STATE_KEY = "jarvis:runtime:finance:v2";
const FINANCE_SNAPSHOT_KEY = "runtime.finance.v2";
const DURABLE_RUNTIME_TTL = 60 * 60 * 24 * 365;

type FallbackStore = Map<string, unknown>;

const globalForJarvis = globalThis as typeof globalThis & {
  __jarvisRuntimeFallback?: FallbackStore;
};

const fallbackStore = globalForJarvis.__jarvisRuntimeFallback ?? new Map<string, unknown>();
globalForJarvis.__jarvisRuntimeFallback = fallbackStore;

async function readValue<T>(key: string): Promise<T | null> {
  try {
    const cache = getCache();
    const value = await cache.get(key);
    return (value ?? null) as T | null;
  } catch {
    return (fallbackStore.get(key) as T | undefined) ?? null;
  }
}

async function writeValue<T>(key: string, value: T, ttl = DURABLE_RUNTIME_TTL): Promise<void> {
  fallbackStore.set(key, value);

  try {
    const cache = getCache();
    await cache.set(key, value, { ttl, tags: ["jarvis-runtime"] });
  } catch {
    // Local development and some preview environments may not expose Runtime Cache.
    // The in-process fallback keeps the app usable without pretending it is durable storage.
  }
}

export async function getLatestPulse(): Promise<JarvisPulse | null> {
  return readValue<JarvisPulse>(LATEST_PULSE_KEY);
}

export async function setLatestPulse(pulse: JarvisPulse): Promise<void> {
  await Promise.all([
    writeValue(LATEST_PULSE_KEY, pulse),
    writeValue(LAST_PULSE_AT_KEY, pulse.ranAt),
  ]);
}

export async function getLastPulseAt(): Promise<string | null> {
  return readValue<string>(LAST_PULSE_AT_KEY);
}

export async function getRecentEvents(): Promise<RuntimeEvent[]> {
  const cached = await readValue<RuntimeEvent[]>(RECENT_EVENTS_KEY);
  if (cached && cached.length) return cached;
  // Cache was evicted or this is a fresh region: rebuild from the durable log.
  const durable = await listDurableEvents({ limit: 100 });
  if (durable.length) await writeValue(RECENT_EVENTS_KEY, durable);
  return durable;
}

export async function appendRuntimeEvent(event: RuntimeEvent): Promise<boolean> {
  const current = (await readValue<RuntimeEvent[]>(RECENT_EVENTS_KEY)) ?? [];
  const next = [event, ...current.filter((item) => item.id !== event.id)].slice(0, 100);
  await writeValue(RECENT_EVENTS_KEY, next);
  return durableWrite("jarvis_runtime_events", ({ db, workspaceId }) =>
    db.from("jarvis_runtime_events").upsert({
      id: event.id,
      workspace_id: workspaceId,
      type: event.type,
      domain: event.domain,
      source: event.source,
      importance: event.importance,
      occurred_at: event.occurredAt,
      received_at: event.receivedAt,
      summary: event.summary,
    }, { onConflict: "id" }),
  );
}

/** Durable event history (beyond the 100 most recent cached events). */
export async function listDurableEvents(options: { type?: string; domain?: RuntimeDomain; since?: string; limit?: number } = {}): Promise<RuntimeEvent[]> {
  const rows = await durableRead<Array<{
    id: string; type: string; domain: RuntimeDomain; source: string; importance: RuntimeEvent["importance"];
    occurred_at: string; received_at: string; summary: string;
  }>>("jarvis_runtime_events", ({ db, workspaceId }) => {
    let query = db.from("jarvis_runtime_events")
      .select("id,type,domain,source,importance,occurred_at,received_at,summary")
      .eq("workspace_id", workspaceId)
      .order("occurred_at", { ascending: false })
      .limit(Math.min(1000, options.limit ?? 100));
    if (options.type) query = query.eq("type", options.type);
    if (options.domain) query = query.eq("domain", options.domain);
    if (options.since) query = query.gte("occurred_at", options.since);
    return query;
  });
  return (rows ?? []).map((row) => ({
    id: row.id,
    type: row.type,
    domain: row.domain,
    source: row.source,
    importance: row.importance,
    occurredAt: row.occurred_at,
    receivedAt: row.received_at,
    summary: row.summary,
  }));
}

export async function getWorkforceState(): Promise<WorkforceState | null> {
  const cached = await readValue<WorkforceState>(WORKFORCE_STATE_KEY);
  if (cached) return cached;

  const durable = await readDurableWorkforceState();
  if (durable) {
    await writeValue(WORKFORCE_STATE_KEY, durable);
    return durable;
  }

  return null;
}

export async function setWorkforceState(state: WorkforceState): Promise<void> {
  await writeValue(WORKFORCE_STATE_KEY, state);
  await writeDurableWorkforceState(state);
}

async function workforceServiceClient() {
  const serverKey = supabaseServerKey();
  if (!serverKey) return null;

  return createClient(supabaseServerUrl(), serverKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

async function primaryWorkspaceId(supabase: NonNullable<Awaited<ReturnType<typeof workforceServiceClient>>>) {
  const { data: workspace, error } = await supabase
    .from("jarvis_workspaces")
    .select("id")
    .eq("slug", "primary")
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (workspace?.id as string | undefined) ?? null;
}

/** Outcome of the most recent durable snapshot write, for local diagnostics. */
export type DurableWriteStatus = { ok: boolean; at: string; key: string; error: string | null };
let lastDurableWrite: DurableWriteStatus | null = null;
export function getLastDurableWrite(): DurableWriteStatus | null {
  return lastDurableWrite;
}

async function readDurableSnapshot<T>(stateKey: string): Promise<T | null> {
  const supabase = await workforceServiceClient();
  if (!supabase) return null;
  try {
    const workspaceId = await primaryWorkspaceId(supabase);
    if (!workspaceId) return null;
    const { data } = await supabase
      .from("jarvis_state_snapshots")
      .select("payload")
      .eq("workspace_id", workspaceId)
      .eq("state_key", stateKey)
      .maybeSingle();
    const payload = data?.payload as { format?: unknown; data?: unknown } | null | undefined;
    if (payload?.format !== "runtime-json" || !payload.data || typeof payload.data !== "object") return null;
    return payload.data as T;
  } catch {
    return null;
  }
}

async function writeDurableSnapshot(stateKey: string, data: unknown, source: string, clientUpdatedAt: string): Promise<void> {
  const supabase = await workforceServiceClient();
  if (!supabase) return;
  const at = new Date().toISOString();
  try {
    const workspaceId = await primaryWorkspaceId(supabase);
    if (!workspaceId) throw new Error("primary workspace row not found (run supabase/migrations)");
    const { error } = await supabase
      .from("jarvis_state_snapshots")
      .upsert({
        workspace_id: workspaceId,
        state_key: stateKey,
        version: 1,
        payload: { format: "runtime-json", data },
        source,
        client_updated_at: clientUpdatedAt,
      }, { onConflict: "workspace_id,state_key" });
    if (error) throw new Error(error.message);
    lastDurableWrite = { ok: true, at, key: stateKey, error: null };
  } catch (error) {
    // Never fail the caller, but never hide it either: the next restart would lose this state.
    const message = error instanceof Error ? error.message : "unknown error";
    lastDurableWrite = { ok: false, at, key: stateKey, error: message };
    console.warn(`[jarvis] durable save of ${stateKey} failed: ${message}`);
  }
}

async function readDurableWorkforceState(): Promise<WorkforceState | null> {
  return readDurableSnapshot<WorkforceState>(WORKFORCE_SNAPSHOT_KEY);
}

async function writeDurableWorkforceState(state: WorkforceState): Promise<void> {
  await writeDurableSnapshot(WORKFORCE_SNAPSHOT_KEY, state, "JARVIS WORKFORCE", state.lastCycleAt ?? new Date().toISOString());
}

/** Small JSON state kept in the runtime cache and saved to Supabase (survives restarts). */
export async function readStoredJson<T>(name: string): Promise<T | null> {
  const cacheKey = `jarvis:runtime:json:${name}`;
  const cached = await readValue<T>(cacheKey);
  if (cached) return cached;
  const durable = await readDurableSnapshot<T>(`runtime.json.${name}`);
  if (durable) await writeValue(cacheKey, durable);
  return durable;
}

export async function writeStoredJson<T>(name: string, value: T): Promise<void> {
  await writeValue(`jarvis:runtime:json:${name}`, value);
  await writeDurableSnapshot(`runtime.json.${name}`, value, "JARVIS", new Date().toISOString());
}

/** One notification sent by the JARVIS notification center (lib/notify.ts). */
export type NotificationRecord = {
  id: string;
  key: string;
  at: string;
  event: string;
  title: string;
  message: string;
  outcomes: Array<{ channel: string; ok: boolean; detail: string }>;
};
const NOTIFY_LOG_KEY = "jarvis:runtime:notifications:v1";
const NOTIFY_LOG_SNAPSHOT_KEY = "runtime.notifications.v1";

export async function getNotificationLog(): Promise<NotificationRecord[]> {
  const cached = await readValue<NotificationRecord[]>(NOTIFY_LOG_KEY);
  if (cached) return cached;
  const durable = (await readDurableSnapshot<{ items: NotificationRecord[] }>(NOTIFY_LOG_SNAPSHOT_KEY))?.items ?? [];
  await writeValue(NOTIFY_LOG_KEY, durable);
  return durable;
}

export async function setNotificationLog(items: NotificationRecord[]): Promise<void> {
  await writeValue(NOTIFY_LOG_KEY, items);
  await writeDurableSnapshot(NOTIFY_LOG_SNAPSHOT_KEY, { items }, "JARVIS NOTIFY", items[0]?.at ?? new Date().toISOString());
}

/** Seller leads found by the Lead Generator (facts only, newest first). */
export type StoredLead = {
  key: string;
  address: string;
  city: string;
  leadType: string;
  ownerOrEstate: string;
  representative: string;
  representativeAddress: string;
  saleDate: string;
  parcel: string;
  firstRead: string;
  source: string;
  dateFound: string;
  vetted: boolean;
  /** Remaining "Candidates (to vet)" columns (older stored leads may not have them). */
  listingLink?: string;
  price?: string;
  beds?: string;
  baths?: string;
  sqft?: string;
  pricePerSqft?: string;
  area?: string;
  /** "Repeat?" column: blank when first seen, otherwise the worker's repeat note. */
  repeat?: string;
  /** Where the lead came from: the legal-notice worker, or the nightly run (Annie's Google Sheet). */
  origin?: "LEGAL_NOTICE" | "NIGHTLY";
  /** Nightly-sheet columns (vetting + Annie's call tracking). */
  tab?: string;
  phone?: string;
  dncChecked?: boolean;
  status?: string;
  notes?: string;
  comps?: string;
  daysOnMarket?: string;
  yearBuilt?: string;
  views?: string;
  saves?: string;
  contacted?: boolean;
  callResult?: string;
  callNotes?: string;
};
export type LeadStore = { updatedAt: string | null; leads: StoredLead[]; processedFiles: string[] };

const LEADS_KEY = "jarvis:runtime:leads:v1";
const LEADS_SNAPSHOT_KEY = "runtime.leads.v1";

export async function getLeadStore(): Promise<LeadStore> {
  const cached = await readValue<LeadStore>(LEADS_KEY);
  if (cached) return cached;
  const durable = await readDurableSnapshot<LeadStore>(LEADS_SNAPSHOT_KEY);
  const store = durable ?? { updatedAt: null, leads: [], processedFiles: [] };
  await writeValue(LEADS_KEY, store);
  return store;
}

export async function setLeadStore(store: LeadStore): Promise<void> {
  await writeValue(LEADS_KEY, store);
  await writeDurableSnapshot(LEADS_SNAPSHOT_KEY, store, "JARVIS LEAD GENERATOR", store.updatedAt ?? new Date().toISOString());
}

export async function getFinanceState(): Promise<FinanceRuntimeState | null> {
  const cached = await readValue<FinanceRuntimeState>(FINANCE_STATE_KEY);
  if (cached) return cached;
  // A local restart empties the in-memory cache: reload the last saved finance picture.
  const durable = await readDurableSnapshot<FinanceRuntimeState>(FINANCE_SNAPSHOT_KEY);
  if (durable) await writeValue(FINANCE_STATE_KEY, durable);
  return durable;
}

export async function setFinanceState(state: FinanceRuntimeState): Promise<void> {
  await writeValue(FINANCE_STATE_KEY, state);
  await writeDurableSnapshot(FINANCE_SNAPSHOT_KEY, state, "JARVIS FINANCE", new Date().toISOString());
}

export function createRuntimeEvent(input: {
  type: string;
  domain?: RuntimeDomain;
  source?: string;
  importance?: RuntimeEvent["importance"];
  occurredAt?: string;
  summary: string;
}): RuntimeEvent {
  return {
    id: crypto.randomUUID(),
    type: sanitizeLabel(input.type, "event.unknown"),
    domain: normalizeDomain(input.domain),
    source: sanitizeLabel(input.source, "jarvis"),
    importance: normalizeImportance(input.importance),
    occurredAt: isIsoDate(input.occurredAt) ? input.occurredAt! : new Date().toISOString(),
    receivedAt: new Date().toISOString(),
    summary: input.summary.trim().slice(0, 500),
  };
}

export function shouldRunPulse(lastRanAt: string | null, minimumMinutes: number): boolean {
  if (!lastRanAt) return true;
  const last = Date.parse(lastRanAt);
  if (!Number.isFinite(last)) return true;
  return Date.now() - last >= minimumMinutes * 60_000;
}

function sanitizeLabel(value: string | undefined, fallback: string): string {
  const cleaned = typeof value === "string" ? value.trim().slice(0, 120) : "";
  return cleaned || fallback;
}

function normalizeDomain(value: unknown): RuntimeDomain {
  const domain = typeof value === "string" ? value.toUpperCase() : "CORE";
  if (domain === "TRADING" || domain === "FINANCE" || domain === "SENTRYOPS" || domain === "LIFE") {
    return domain;
  }
  return "CORE";
}

function normalizeImportance(value: unknown): RuntimeEvent["importance"] {
  const level = typeof value === "string" ? value.toUpperCase() : "NORMAL";
  if (level === "BACKGROUND" || level === "IMPORTANT" || level === "TIME_SENSITIVE" || level === "CRITICAL") {
    return level;
  }
  return "NORMAL";
}

function isIsoDate(value: unknown): value is string {
  return typeof value === "string" && Number.isFinite(Date.parse(value));
}
