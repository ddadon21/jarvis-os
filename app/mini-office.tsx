"use client";

import { useEffect, useRef, useState } from "react";
import AgentFigure from "./agent-figure";
import { profileFor } from "./agent-profiles";
import type { useWorkforce } from "./use-workforce";
import styles from "./mini-office.module.css";

type Workforce = ReturnType<typeof useWorkforce>;

/**
 * The persistent miniature office: tiny desks and agents reflecting real state.
 * No permanent text; the employees themselves are the entry point to the Floor.
 * Shows the most relevant agents (desktop up to 4, phone up to 3).
 */
export default function MiniOffice({ workforce, onOpen }: { workforce: Workforce; onOpen: (origin: DOMRect) => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  const [visible, setVisible] = useState(true);
  const [compact, setCompact] = useState(false);

  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const io = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting));
    io.observe(node);
    const mq = window.matchMedia("(max-width: 760px), (max-height: 520px) and (orientation: landscape)");
    const sync = () => setCompact(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => { io.disconnect(); mq.removeEventListener("change", sync); };
  }, []);

  const shown = workforce.ranked.slice(0, compact ? 3 : 4);
  const working = workforce.ranked.filter((agent) => workforce.states.get(agent.id) === "running").length;
  const draining = workforce.ranked.filter((agent) => workforce.states.get(agent.id) === "draining").length;
  const label = `Open the Floor: ${workforce.agents.length} agents, ${working} working${draining ? `, ${draining} finishing an attempt before pausing` : ""}${workforce.approvals.length ? `, ${workforce.approvals.length} waiting for approval` : ""}. ` +
    shown.map((agent) => `${profileFor(agent).name} ${workforce.states.get(agent.id)}`).join(", ");

  return (
    <button
      ref={ref}
      type="button"
      className={`${styles.office} ${compact ? styles.compact : ""} ${visible ? "" : "jv-paused"}`}
      onClick={() => ref.current && onOpen(ref.current.getBoundingClientRect())}
      aria-label={label}
      title={label}
    >
      <span className={styles.plate} aria-hidden="true" />
      {shown.map((agent, index) => (
        <span key={agent.id} className={`${styles.slot} ${styles[`slot${index}`]}`}>
          <AgentFigure
            state={workforce.states.get(agent.id) ?? "idle"}
            pulse={Boolean(workforce.handoff && workforce.handoff.summary.toUpperCase().includes(profileFor(agent).name))}
          />
        </span>
      ))}
      {!workforce.loaded ? <span className={styles.loading} aria-hidden="true" /> : null}
      {workforce.approvals.length ? <span className={styles.badge} aria-hidden="true">{workforce.approvals.length}</span> : null}
    </button>
  );
}
