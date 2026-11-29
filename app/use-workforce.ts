"use client";

import { useCallback, useEffect, useState } from "react";
import type { WorkforceAgent, WorkforceTask } from "./agent-profiles";

export type WorkforceEvent = { id: string; type?: string; summary: string; domain?: string; at?: string; createdAt?: string; importance?: string };
export type FloorState = "running" | "idle" | "queued" | "blocked" | "failed" | "offline" | "setup";
type Payload = {
  workforce?: { agents?: WorkforceAgent[]; tasks?: WorkforceTask[]; operatingSystem?: { chiefOfStaff?: { highestLeverage?: string; brief?: string } } };
  recentEvents?: WorkforceEvent[];
};

/** Real visual state for an agent, from its own status and its tasks (never invented). */
export function floorState(agent: WorkforceAgent, tasks: WorkforceTask[]): FloorState {
  const mine = tasks.filter((task) => task.assignedTo === agent.id);
  if (agent.status === "ERROR") return "failed";
  if (agent.status === "RUNNING" || mine.some((task) => task.status === "RUNNING")) return "running";
  if (agent.status === "BLOCKED" || mine.some((task) => task.status === "BLOCKED")) {
    // An Observer that isn't connected is dormant rather than "blocked".
    return /not connected|offline|pair/i.test(agent.lastResult ?? "") ? "offline" : "blocked";
  }
  if (mine.some((task) => task.status === "QUEUED" || task.status === "WAITING_APPROVAL")) return "queued";
  if (agent.setupNeeded?.length) return "setup";
  return "idle";
}

/** Order of interest: who needs attention or is working comes first. */
const RANK: Record<FloorState, number> = { failed: 0, running: 1, blocked: 2, queued: 3, setup: 4, idle: 5, offline: 6 };

export function useWorkforce(intervalMs = 10_000, enabled = true) {
  const [data, setData] = useState<Payload | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const response = await fetch("/api/workforce", { cache: "no-store" });
      if (response.ok) setData((await response.json()) as Payload);
    } catch {
      // keep the last good view
    }
  }, []);

  useEffect(() => {
    if (!enabled) return;
    void refresh();
    let timer: number | null = null;
    const start = () => { if (timer == null) timer = window.setInterval(() => void refresh(), intervalMs); };
    const stop = () => { if (timer != null) { window.clearInterval(timer); timer = null; } };
    const onVisibility = () => (document.hidden ? stop() : (void refresh(), start()));
    if (!document.hidden) start();
    document.addEventListener("visibilitychange", onVisibility);
    return () => { stop(); document.removeEventListener("visibilitychange", onVisibility); };
  }, [enabled, intervalMs, refresh]);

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
  const states = new Map(agents.map((agent) => [agent.id, floorState(agent, tasks)] as const));
  const ranked = [...agents].sort((a, b) => RANK[states.get(a.id)!] - RANK[states.get(b.id)!]);
  const approvals = tasks.filter((task) => task.status === "WAITING_APPROVAL");
  // A handoff in the last minute pulses between the two desks.
  const handoff = events.find((event) => event.type === "workforce.handoff" && Date.now() - Date.parse(event.at ?? event.createdAt ?? "") < 60_000) ?? null;

  return {
    loaded: data !== null,
    agents,
    ranked,
    tasks,
    events,
    states,
    approvals,
    handoff,
    chiefOfStaff: data?.workforce?.operatingSystem?.chiefOfStaff ?? null,
    busy,
    refresh,
    decide: (taskId: string, decision: "APPROVED" | "DENIED") => post({ action: "DECIDE", taskId, decision }),
    runTask: (taskId: string) => post({ action: "RUN_TASK", taskId }),
    assign: (title: string, assignedTo: string) => post({ action: "ADD_TASK", title, assignedTo, priority: "HIGH" }),
  };
}
