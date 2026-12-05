"use client";

import { Activity, Minimize2, Pause, Play, RotateCw, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import AgentFigure from "./agent-figure";
import { profileFor, timeAgo, type WorkforceAgent, type WorkforceTask } from "./agent-profiles";
import FullscreenButton from "./fullscreen-button";
import JarvisPresence from "./jarvis-presence";
import { TradingMainScreen, useTradingFeed } from "./agents-floor";
import type { FloorState, useWorkforce } from "./use-workforce";
import styles from "./floor-scene.module.css";

type Workforce = ReturnType<typeof useWorkforce>;

const STATE_LABEL: Record<FloorState, string> = {
  running: "WORKING", draining: "PAUSE REQUESTED", unconfirmed: "STATUS UNVERIFIED", idle: "ON STANDBY", paused: "PAUSED",
  queued: "QUEUED", blocked: "BLOCKED", failed: "FAILED", offline: "OFFLINE", setup: "NEEDS SETUP",
};

/**
 * The Floor as a place inside JARVIS (not a window): the same black room and red light,
 * JARVIS core in the middle, real agents at their desks. Opens by "zooming in" from the
 * mini office. Desktop: spatial room + contextual HUD. Phone: vertical room + bottom sheet.
 */
export default function FloorScene({ workforce, origin, onClose }: { workforce: Workforce; origin: DOMRect | null; onClose: () => void }) {
  const [selected, setSelected] = useState<string | null>(null);
  const [sheet, setSheet] = useState<"approvals" | "activity" | null>(null);
  const [closing, setClosing] = useState(false);
  const closeButton = useRef<HTMLButtonElement>(null);
  // The orb canvas measures itself on mount: wait until the zoom-in has settled.
  const [coreReady, setCoreReady] = useState(false);
  useEffect(() => { const timer = window.setTimeout(() => setCoreReady(true), 460); return () => window.clearTimeout(timer); }, []);

  const close = useCallback(() => {
    if (closing) return;
    setClosing(true);
    window.setTimeout(onClose, 320);
  }, [closing, onClose]);

  useEffect(() => {
    closeButton.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (selected || sheet) { setSelected(null); setSheet(null); } else close();
    };
    window.addEventListener("keydown", onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", onKey); document.body.style.overflow = previous; };
  }, [close, selected, sheet]);

  // Supervisor leads; everyone else around the core in order of interest.
  const supervisor = workforce.agents.find((agent) => agent.id === "SUPERVISOR") ?? null;
  const others = workforce.ranked.filter((agent) => agent.id !== "SUPERVISOR");
  const flank = others.slice(0, 2);
  const rest = others.slice(2);
  const agent = workforce.agents.find((item) => item.id === selected) ?? null;

  const style = origin
    ? ({ "--ox": `${origin.left + origin.width / 2}px`, "--oy": `${origin.top + origin.height / 2}px` } as CSSProperties)
    : undefined;

  const station = (item: WorkforceAgent) => {
    const state = workforce.states.get(item.id) ?? "idle";
    const profile = profileFor(item);
    const execution = workforce.executions.get(item.id);
    return (
      <button
        key={item.id}
        type="button"
        className={`${styles.station} ${selected === item.id ? styles.stationOn : ""} ${selected && selected !== item.id ? styles.stationDim : ""}`}
        onClick={() => { setSheet(null); setSelected(selected === item.id ? null : item.id); }}
        aria-pressed={selected === item.id}
        aria-label={`${profile.name}: ${STATE_LABEL[state]}${execution ? `. ${execution.title}` : ""}`}
      >
        <AgentFigure state={state} pulse={Boolean(workforce.handoff?.summary.toUpperCase().includes(profile.name))} />
        <span className={styles.name}>{profile.name}</span>
        <span className={`${styles.state} ${styles[`s_${state}`]}`}>{STATE_LABEL[state]}</span>
      </button>
    );
  };

  if (typeof document === "undefined") return null;
  return createPortal(
    <div className={`${styles.floor} ${origin ? styles.fromOrigin : ""} ${closing ? styles.closing : ""}`} style={style} role="dialog" aria-modal="true" aria-label="The Floor">
      <div className={styles.light} aria-hidden="true" />

      <header className={styles.bar}>
        <div className={styles.mark}><i /> <span className={styles.markJarvis}>JARVIS</span> <b>FLOOR</b></div>
        <div className={styles.barRight}>
          <button
            type="button"
            className={`${styles.pill} ${workforce.loopOn ? styles.pillLive : ""}`}
            disabled={workforce.busy}
            onClick={() => void workforce.setLoop(!workforce.loopOn)}
            aria-label={workforce.loopOn ? "Workforce running 24/7. Pause every agent's schedule" : "Workforce paused. Start the 24/7 schedule"}
            title={workforce.loopOn ? "Workforce running 24/7 (tap to pause)" : "Workforce paused (tap to start 24/7)"}
          >
            {workforce.loopOn ? <Pause size={14} /> : <Play size={14} />}<span className={styles.pillText}>&nbsp;{workforce.loopOn ? "24/7 ON" : "PAUSED"}</span>
          </button>
          <button type="button" className={`${styles.pill} ${workforce.approvals.length ? styles.pillHot : ""}`} onClick={() => { setSelected(null); setSheet(sheet === "approvals" ? null : "approvals"); }} aria-label={`Approvals: ${workforce.approvals.length}`}>
            <span className={styles.pillDot} /> {workforce.approvals.length}<span className={styles.pillText}>&nbsp;APPROVALS</span>
          </button>
          <button type="button" className={styles.icon} onClick={() => { setSelected(null); setSheet(sheet === "activity" ? null : "activity"); }} aria-label="Activity" title="Activity"><Activity size={16} /></button>
          <FullscreenButton />
          <button ref={closeButton} type="button" className={styles.icon} onClick={close} aria-label="Leave the Floor" title="Leave the Floor"><Minimize2 size={16} /></button>
        </div>
      </header>

      <div className={styles.world} onClick={(event) => { if (event.target === event.currentTarget) setSelected(null); }}>
        <div className={styles.room}>
          {supervisor ? <div className={styles.rowTop}>{station(supervisor)}</div> : null}
          <div className={styles.rowCore}>
            {flank[0] ? station(flank[0]) : <span className={styles.spacer} />}
            <div className={styles.core} aria-label="JARVIS core">
              {coreReady ? <JarvisPresence state="STANDBY" variant="hero" label="" /> : <span className={styles.coreSpace} />}
              <span>JARVIS CORE</span>
            </div>
            {flank[1] ? station(flank[1]) : <span className={styles.spacer} />}
          </div>
          {rest.length ? <div className={styles.rowRest}>{rest.map(station)}</div> : null}
          {!workforce.loaded ? <p className={styles.empty}>Connecting to the workforce…</p> : null}
        </div>
      </div>

      {agent?.id === "TRADING_OBSERVER" ? <ObserverPositionCard /> : null}
      {agent ? <AgentHud agent={agent} workforce={workforce} onClose={() => setSelected(null)} /> : null}

      {sheet === "approvals" ? (
        <Sheet title="APPROVALS" onClose={() => setSheet(null)}>
          {workforce.approvals.length ? workforce.approvals.map((task) => (
            <div key={task.id} className={styles.item}>
              <b>{task.title}</b>
              <small>{profileFor({ id: task.assignedTo, domain: task.domain, currentWork: "" }).name} · {task.governance?.reason ?? "Waiting for your decision."}</small>
              <div className={styles.actions}>
                <button type="button" disabled={workforce.busy} onClick={() => void workforce.decide(task.id, "APPROVED")}>APPROVE</button>
                <button type="button" disabled={workforce.busy} onClick={() => void workforce.decide(task.id, "DENIED")}>DENY</button>
              </div>
            </div>
          )) : <p className={styles.quiet}>Nothing is waiting on you.</p>}
        </Sheet>
      ) : null}

      {sheet === "activity" ? (
        <Sheet title="ACTIVITY" onClose={() => setSheet(null)}>
          {workforce.chiefOfStaff?.highestLeverage ? (
            <div className={styles.item}><small>CHIEF OF STAFF</small><b>{workforce.chiefOfStaff.highestLeverage}</b></div>
          ) : null}
          <h4 className={styles.sub}>FINISHED WORK</h4>
          {workforce.tasks.filter((task) => task.status === "DONE").slice(0, 8).map((task) => (
            <div key={task.id} className={styles.line}><span>{task.verification?.state ?? "DONE"}</span>{task.title}<em>{timeAgo(task.updatedAt)}</em></div>
          ))}
          <h4 className={styles.sub}>SIGNAL FEED</h4>
          {workforce.events.slice(0, 16).map((event) => (
            <div key={event.id} className={styles.line}><span>{event.domain ?? "CORE"}</span>{event.summary}</div>
          ))}
          {!workforce.events.length ? <p className={styles.quiet}>No signals yet.</p> : null}
        </Sheet>
      ) : null}
    </div>,
    document.body,
  );
}

/** Contextual HUD for one agent. Desktop: beside the room. Phone: bottom sheet. */
function AgentHud({ agent, workforce, onClose }: { agent: WorkforceAgent; workforce: Workforce; onClose: () => void }) {
  const profile = profileFor(agent);
  const state = workforce.states.get(agent.id) ?? "idle";
  const execution = workforce.executions.get(agent.id);
  const tasks = useMemo(
    () => workforce.tasks.filter((task) => task.assignedTo === agent.id).sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)),
    [agent.id, workforce.tasks],
  );
  const latest: WorkforceTask | undefined = tasks[0];
  const [title, setTitle] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const runnable = latest && ["QUEUED", "FAILED"].includes(latest.status) && ["AUTO_PROCEED", "USER_AUTHORIZED"].includes(latest.governance?.action ?? "");

  return (
    <Sheet title={profile.name} subtitle={`${profile.role} · ${profile.station}`} onClose={onClose} hud>
      <div className={styles.hudState}>
        <span className={`${styles.state} ${styles[`s_${state}`]}`}>{STATE_LABEL[state]}</span>
        <em>{state === "draining" ? "current attempt still running" : workforce.stale ? "workforce feed is stale" : workforce.paused.has(agent.id) ? "paused by you" : workforce.loopOn ? `cycle every 15 min · last ${timeAgo(agent.lastRanAt)}` : `24/7 schedule off · last ${timeAgo(agent.lastRanAt)}`}</em>
        <button
          type="button"
          className={styles.icon}
          disabled={workforce.busy}
          onClick={() => void workforce.setAgentPaused(agent.id, !workforce.paused.has(agent.id))}
          aria-label={workforce.paused.has(agent.id) ? `Resume ${profile.name}` : `Pause ${profile.name}`}
          title={workforce.paused.has(agent.id) ? `Resume ${profile.name}` : `Pause ${profile.name}`}
        >
          {workforce.paused.has(agent.id) ? <Play size={15} /> : <Pause size={15} />}
        </button>
        <button
          type="button"
          className={styles.icon}
          disabled={workforce.busy || workforce.paused.has(agent.id)}
          onClick={() => void workforce.runCycle()}
          aria-label="Run a cycle now"
          title={workforce.paused.has(agent.id) ? "Resume it first" : "Run now: one real workforce cycle (same as Real Estate's Run now)"}
        >
          <RotateCw size={14} />
        </button>
      </div>
      {agent.incidents?.length ? <div className={styles.item}><small>WHAT BROKE</small>{agent.incidents.map((item) => <b key={item} className={styles.bad}>{item}</b>)}</div> : null}
      {agent.setupNeeded?.length ? <div className={styles.item}><small>NEEDS SETUP</small>{agent.setupNeeded.slice(0, 4).map((item) => <span key={item}>{item}</span>)}</div> : null}
      {execution ? (
        <div className={styles.item}>
          <small>ACTIVE ASSIGNMENT</small><b>{execution.title}</b>
          <span>Worker heartbeat {timeAgo(new Date(execution.heartbeatAt).toISOString())}</span>
        </div>
      ) : <div className={styles.item}><small>LAST ASSIGNMENT</small><b>{agent.currentWork || "—"}</b></div>}
      <div className={styles.item}><small>LATEST RESULT</small><span className={styles.clamp}>{agent.lastResult || "—"}</span></div>
      {latest ? (
        <div className={styles.item}>
          <small>LATEST TASK · {latest.status.replace(/_/g, " ")}{latest.verification ? ` · ${latest.verification.state}` : ""}</small>
          <b>{latest.title}</b>
          {latest.evidence.length ? <div className={styles.chips}>{latest.evidence.slice(0, 6).map((item) => <span key={item}>{item.slice(0, 48)}</span>)}</div> : null}
          <div className={styles.actions}>
            {latest.status === "WAITING_APPROVAL" ? (
              <>
                <button type="button" disabled={workforce.busy} onClick={() => void workforce.decide(latest.id, "APPROVED")}>APPROVE</button>
                <button type="button" disabled={workforce.busy} onClick={() => void workforce.decide(latest.id, "DENIED")}>DENY</button>
              </>
            ) : null}
            {runnable ? <button type="button" disabled={workforce.busy} onClick={() => void workforce.runTask(latest.id)}>RUN NOW</button> : null}
          </div>
        </div>
      ) : null}
      <form
        className={styles.assign}
        onSubmit={async (event) => {
          event.preventDefault();
          if (title.trim().length < 8) { setNote("Describe the work in a few more words."); return; }
          const result = await workforce.assign(title.trim(), agent.id);
          setNote(result.ok ? "Assigned. It runs on the next cycle (or Run now)." : "Couldn't assign that.");
          if (result.ok) setTitle("");
        }}
      >
        <small>GIVE {profile.name} WORK</small>
        <input value={title} onChange={(event) => setTitle(event.target.value)} placeholder={`What should ${profile.name.toLowerCase()} do?`} enterKeyHint="send" />
        {note ? <em>{note}</em> : null}
      </form>
    </Sheet>
  );
}

/** One surface type for HUD / approvals / activity: side panel on desktop, bottom sheet on phone (drag down to close). */
function Sheet({ title, subtitle, onClose, children, hud = false }: { title: string; subtitle?: string; onClose: () => void; children: ReactNode; hud?: boolean }) {
  const start = useRef<number | null>(null);
  const [drag, setDrag] = useState(0);
  return (
    <aside className={`${styles.sheet} ${hud ? styles.sheetHud : ""}`} style={drag ? { transform: `translateY(${drag}px)` } : undefined} aria-label={title}>
      <div
        className={styles.grab}
        onTouchStart={(event) => { start.current = event.touches[0].clientY; }}
        onTouchMove={(event) => { if (start.current != null) setDrag(Math.max(0, event.touches[0].clientY - start.current)); }}
        onTouchEnd={() => { if (drag > 90) onClose(); setDrag(0); start.current = null; }}
        aria-hidden="true"
      />
      <header className={styles.sheetHead}>
        <div><strong>{title}</strong>{subtitle ? <small>{subtitle}</small> : null}</div>
        <button type="button" className={styles.icon} onClick={onClose} aria-label={`Close ${title}`}><X size={16} /></button>
      </header>
      <div className={styles.sheetBody}>{children}</div>
    </aside>
  );
}

/** The Observer's live position (entry, stop, target, price) beside its HUD, like the original desk monitor. */
function ObserverPositionCard() {
  const trading = useTradingFeed(true);
  return (
    <section className={styles.positionCard} aria-label="Observer live position">
      <TradingMainScreen state={trading.state} ticks={trading.ticks} failed={trading.failed} tall />
    </section>
  );
}
