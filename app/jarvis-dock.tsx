"use client";

import { Settings } from "lucide-react";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import JarvisOverlay from "./jarvis-overlay";
import fl from "./floating.module.css";
import ObsidianBridgePanel from "./obsidian-bridge-panel";
import WorkforcePanel from "./workforce-panel";
import { everyVisible } from "./visible-interval";

// The full floor is heavy; load it only when it opens.
const WorkforceWorld = dynamic(() => import("./workforce-world"), { ssr: false, loading: () => <p style={{ color: "#8b8f96" }}>Opening the floor…</p> });

type DockAgent = { id: string; status: string; setupNeeded?: string[]; currentWork?: string };
type DockEvent = { id: string; summary: string; domain: string; at?: string; createdAt?: string };

const NAMES: Record<string, string> = { SUPERVISOR: "Supervisor", TRADING_OBSERVER: "Trading Observer", DEAL_FINDER: "Lead Generator" };

function dotClass(agent: DockAgent) {
  if (agent.status === "ERROR") return fl.dotError;
  if (agent.status === "RUNNING") return fl.dotWorking;
  if (agent.setupNeeded?.length) return fl.dotSetup;
  return fl.dotIdle;
}

/**
 * Bottom-left dock on the Work stage: a small live view of the agents floor (click to
 * widen into the full floor) above the settings button (events, working now, Obsidian,
 * and whatever the current domain puts in its settings slot).
 */
export default function JarvisDock({ events, extraSettings }: { events: DockEvent[]; extraSettings?: ReactNode }) {
  const [agents, setAgents] = useState<DockAgent[]>([]);
  const [floorOpen, setFloorOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const response = await fetch("/api/workforce", { cache: "no-store" });
        if (!response.ok) return;
        const payload = (await response.json()) as { workforce?: { agents?: DockAgent[] } };
        if (!cancelled) setAgents(payload.workforce?.agents ?? []);
      } catch {
        // The dock just keeps its last view.
      }
    }
    void load();
    const timer = everyVisible(load, 15_000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, []);

  useEffect(() => {
    // Let domain screens (e.g. Trading) fill the settings slot while it is open.
    const timer = window.setTimeout(() => window.dispatchEvent(new CustomEvent("jarvis:settings-changed")), 30);
    return () => window.clearTimeout(timer);
  }, [settingsOpen]);

  const closeFloor = useCallback(() => setFloorOpen(false), []);
  const closeSettings = useCallback(() => setSettingsOpen(false), []);

  return (
    <>
      <div className={fl.dock}>
        <button type="button" className={fl.miniFloor} onClick={() => setFloorOpen(true)} aria-label="Open the agents floor">
          <small>THE FLOOR</small>
          <div className={fl.miniAgents}>
            {agents.length ? agents.map((agent) => (
              <span key={agent.id} className={fl.miniAgent}>
                <i className={`${fl.dot} ${dotClass(agent)}`} />
                {NAMES[agent.id] ?? agent.id}
              </span>
            )) : <span className={fl.miniAgent}><i className={fl.dot} />Loading…</span>}
          </div>
        </button>
        <button type="button" className={fl.settingsButton} onClick={() => setSettingsOpen(true)} aria-label="Settings">
          <Settings size={18} />
        </button>
      </div>

      <JarvisOverlay open={floorOpen} title="THE FLOOR" subtitle="Your agents, live" onClose={closeFloor} wide origin="bottom-left">
        <WorkforceWorld />
      </JarvisOverlay>

      <JarvisOverlay open={settingsOpen} title="SETTINGS" subtitle="Events, agents at work, notes and extras" onClose={closeSettings}>
        <section className={fl.settingsSection}>
          <h3>EVENTS</h3>
          {events.length ? events.slice(0, 12).map((event) => (
            <div key={event.id} className={fl.eventLine}><span>{event.domain}</span>{event.summary}</div>
          )) : <div className={fl.eventLine}>No events yet.</div>}
        </section>
        <section className={fl.settingsSection}>
          <h3>WORKING NOW</h3>
          <WorkforcePanel />
        </section>
        <section className={fl.settingsSection}>
          <h3>OBSIDIAN</h3>
          <ObsidianBridgePanel />
        </section>
        {extraSettings}
        <section className={fl.settingsSection}>
          <h3>TRADING EXTRAS</h3>
          <div id="jarvis-settings-trading" />
        </section>
      </JarvisOverlay>
    </>
  );
}
