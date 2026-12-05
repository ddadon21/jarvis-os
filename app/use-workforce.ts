"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { WorkforceAgent, WorkforceTask } from "./agent-profiles";
import type { WorkforceExecution } from "../lib/workforce-execution";

export type WorkforceEvent = { id: string; type?: string; summary: string; domain?: string; at?: string; createdAt?: string; importance?: string };
export type FloorState = "running" | "draining" | "unconfirmed" | "idle" | "queued" | "blocked" | "failed" | "offline" | "setup" | "paused";
type ExecutionPayload = {
  pausedAgents?: string[];
  executions?: WorkforceExecution[];
  servedAt?: number;
};
type Payload = ExecutionPayload & {
  workforce?: {
    autonomy?: { enabled?: boolean; cadenceMinutes?: number }; agents?: WorkforceAgent[]; tasks?: WorkforceTask[]; operatingSystem?: { chiefOfStaff?: { highestLeverage?: string; brief?: string } } };
  recentEvents?: WorkforceEvent[];
};

const PROOF_MAX_AGE_MS = 30_000;

export function executionIsFresh(execution: WorkforceExecution, servedAt: number, elapsedMs: number) {
  const observedAge = servedAt - execution.heartbeatAt;
  return observedAge >= 0 && observedAge + Math.max(0, elapsedMs) < PROOF_MAX_AGE_MS;
}

/** A runtime proof is required to animate active work. Snapshot statuses can outlive the worker. */
export function floorState(agent: WorkforceAgent, tasks: WorkforceTask[], paused = false, active = false, stale = false): FloorState {
  if (active) return paused ? "draining" : "running";
  if (stale) return "unconfirmed";
  if (paused) return "paused";
  const mine = tasks.filter((task) => task.assignedTo === agent.id);
  if (agent.status === "ERROR") return "failed";
  if (agent.status === "RUNNING" || mine.some((task) => task.status === "RUNNING")) return "unconfirmed";
  if (agent.status === "BLOCKED" || mine.some((task) => task.status === "BLOCKED")) {
    // An Observer that isn't connected is dormant rather than "blocked".
    return /not connected|offline|pair/i.test(agent.lastResult ?? "") ? "offline" : "blocked";
  }
  if (mine.some((task) => task.status === "QUEUED" || task.status === "WAITING_APPROVAL")) return "queued";
  if (agent.setupNeeded?.length) return "setup";
  return "idle";
}

/** Order of interest: who needs attention or is working comes first. */
const RANK: Record<FloorState, number> = { failed: 0, running: 1, draining: 2, blocked: 3, unconfirmed: 4, queued: 5, setup: 6, idle: 7, paused: 8, offline: 9 };

export function useWorkforceFeed<T extends ExecutionPayload>(intervalMs = 10_000, enabled = true) {
  const [sample, setSample] = useState<{ data: T; requestedAt: number; receivedAt: number } | null>(null);
  const [clock, setClock] = useState(0);
  const [loadFailed, setLoadFailed] = useState(false);
  const requestSequence = useRef(0);
  const acceptedSequence = useRef(0);

  const refresh = useCallback(async () => {
    const sequence = ++requestSequence.current;
    const requestedAt = performance.now();
    try {
      const response = await fetch("/api/workforce", { cache: "no-store" });
      if (!response.ok) throw new Error("Workforce status unavailable");
      const data = await response.json() as T;
      if (sequence < acceptedSequence.current) return;
      acceptedSequence.current = sequence;
      const receivedAt = performance.now();
      setSample({ data, requestedAt, receivedAt });
      setClock(receivedAt);
      setLoadFailed(false);
    } catch {
      if (sequence >= acceptedSequence.current) setLoadFailed(true);
    }
  }, []);

  useEffect(() => {
    if (!enabled) return;
    void refresh();
    let timer: number | null = null;
    const start = () => { if (timer == null) timer = window.setInterval(() => void refresh(), intervalMs); };
    const stop = () => { if (timer != null) { window.clearInterval(timer); timer = null; } };
    const onVisibility = () => {
      if (document.hidden) stop();
      else { setClock(performance.now()); void refresh(); start(); }
    };
    if (!document.hidden) start();
    const clockTimer = window.setInterval(() => setClock(performance.now()), 1000);
    document.addEventListener("visibilitychange", onVisibility);
    return () => { stop(); window.clearInterval(clockTimer); document.removeEventListener("visibilitychange", onVisibility); };
  }, [enabled, intervalMs, refresh]);

  const data = sample?.data;
  const elapsedMs = sample ? Math.max(clock, sample.receivedAt) - sample.requestedAt : 0;
  const stale = elapsedMs >= PROOF_MAX_AGE_MS;
  const executions = new Map<string, WorkforceExecution>();
  for (const execution of data?.executions ?? []) {
    if (!executionIsFresh(execution, data?.servedAt ?? 0, elapsedMs)) continue;
    const current = executions.get(execution.agentId);
    if (!current || current.startedAt < execution.startedAt) executions.set(execution.agentId, execution);
  }
  return { data, executions, stale, loadFailed, refresh };
}

export function useWorkforce(intervalMs = 10_000, enabled = true) {
  const { data, executions, stale, refresh } = useWorkforceFeed<Payload>(intervalMs, enabled);
  const [busy, setBusy] = useState(false);

  const post = useCallback(async (body: Record<string, unknown>) => {
    setBusy(true);
    try {
      const response = await fetch("/api/workforce", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const payload = await response.json().catch(() => ({}));
      await refresh();
      return { ok: response.ok, payload };
    } finally {
      setBusy(false);
    }
  }, [refresh]);

  const agents = data?.workforce?.agents ?? [];
  const tasks = data?.workforce?.tasks ?? [];
  const events = data?.recentEvents ?? [];
  const pausedSet = new Set(data?.pausedAgents ?? []);
  const states = new Map(agents.map((agent) => [agent.id, floorState(agent, tasks, pausedSet.has(agent.id), executions.has(agent.id), stale)] as const));
  const ranked = [...agents].sort((a, b) => RANK[states.get(a.id)!] - RANK[states.get(b.id)!]);
  const approvals = tasks.filter((task) => task.status === "WAITING_APPROVAL");
  // A handoff in the last minute pulses between the two desks.
  const handoff = events.find((event) => event.type === "workforce.handoff" && Date.now() - Date.parse(event.at ?? event.createdAt ?? "") < 60_000) ?? null;

  return {
    loaded: data !== undefined,
    agents,
    ranked,
    tasks,
    events,
    states,
    executions,
    stale,
    approvals,
    handoff,
    chiefOfStaff: data?.workforce?.operatingSystem?.chiefOfStaff ?? null,
    paused: pausedSet,
    /** The 24/7 workforce loop (every agent's scheduled cycle). */
    loopOn: Boolean(data?.workforce?.autonomy?.enabled),
    busy,
    refresh,
    setAgentPaused: (agentId: string, pause: boolean) => post({ action: pause ? "PAUSE_AGENT" : "RESUME_AGENT", agentId }),
    setLoop: async (on: boolean) => {
      setBusy(true);
      try {
        const response = await fetch("/api/workforce/always-on?manual=1", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: on ? "START" : "STOP", cadenceMinutes: 15 }) });
        await refresh();
        return response.ok;
      } finally {
        setBusy(false);
      }
    },
    decide: (taskId: string, decision: "APPROVED" | "DENIED") => post({ action: "DECIDE", taskId, decision }),
    runTask: (taskId: string) => post({ action: "RUN_TASK", taskId }),
    /** Runs one real workforce cycle now (the same cycle the 24/7 schedule runs; paused agents are skipped). */
    runCycle: () => post({ action: "RUN_CYCLE" }),
    assign: (title: string, assignedTo: string) => post({ action: "ADD_TASK", title, assignedTo, priority: "HIGH" }),
  };
}
