"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useJarvisVoice } from "../jarvis-voice";
import JarvisPresence from "../jarvis-presence";
import JarvisLocalClock from "../jarvis-local-clock";
import TradingCockpit from "../trading-cockpit";
import DomainGoals from "../domain-goals";
import JarvisDock from "../jarvis-dock";
import AskJarvis from "../ask-jarvis";
import FullscreenButton from "../fullscreen-button";
import MiniOffice from "../mini-office";
import FloorScene from "../floor-scene";
import { useWorkforce } from "../use-workforce";
import fl from "../floating.module.css";
import styles from "./modes.module.css";
import "./ambient.css";

type Mode = "home" | "trading";
type RuntimeEvent = { id: string; summary: string; domain: string; importance?: string };

function modeFromUrl(): Mode {
  if (typeof window === "undefined") return "home";
  return new URLSearchParams(window.location.search).get("mode") === "trading" ? "trading" : "home";
}

/**
 * Home is the master JARVIS environment. Modes (Trading first) transform this same room:
 * the orb recedes slightly, a low red light comes up, and the mode's data materializes in
 * front of Jarvis. No page change, no reset.
 */
export default function AmbientPage() {
  const { voiceState, caption } = useJarvisVoice();
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("home");
  const [events, setEvents] = useState<RuntimeEvent[]>([]);

  useEffect(() => {
    setMode(modeFromUrl());
    const onPop = () => setMode(modeFromUrl());
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const switchMode = useCallback((next: Mode) => {
    setMode(next);
    const url = next === "home" ? "/home" : `/home?mode=${next}`;
    window.history.pushState(null, "", url);
  }, []);

  const active = mode !== "home";
  const workforce = useWorkforce(10_000, active);
  const [floorOrigin, setFloorOrigin] = useState<DOMRect | null>(null);
  const [floorOpen, setFloorOpen] = useState(false);

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    async function load() {
      try {
        const response = await fetch("/api/system/status", { cache: "no-store" });
        const body = (await response.json()) as { events?: RuntimeEvent[] };
        if (!cancelled) setEvents(body.events ?? []);
      } catch { /* settings just shows no events */ }
    }
    void load();
    const timer = window.setInterval(load, 30_000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [active]);

  // Account / payout / execution / review status beside the calendar (no title, no last item).
  const status = useMemo(() => (
    <DomainGoals domain="TRADING" events={events as never} variant="status" hide={["SCALE FUNDED CAPITAL"]} />
  ), [events]);
  const command = useMemo(() => <AskJarvis domain="TRADING" placeholder="Ask about this account…" />, []);
  const [navOpen, setNavOpen] = useState(false);

  return (
    <main className={`ambient-shell voice-${voiceState.toLowerCase()}`}>
      <div className="ambient-grid" />
      <div className={`${styles.redRoom} ${styles.redRoomTrading} ${active ? styles.redRoomOn : ""}`} aria-hidden="true" />

      <div className={`${styles.modeMark} ${active ? styles.modeMarkOn : ""}`}>
        <button type="button" className={styles.modeButton} onClick={() => setNavOpen((open) => !open)} aria-expanded={navOpen} aria-haspopup="menu" tabIndex={active ? 0 : -1}>
          <i /> JARVIS <b>{mode === "trading" ? "TRADING" : ""}</b>
        </button>
        {navOpen && active ? (
          <div className={styles.modeMenu} role="menu">
            <button type="button" role="menuitem" onClick={() => { setNavOpen(false); switchMode("home"); }}>HOME</button>
            <button type="button" role="menuitem" className={mode === "trading" ? styles.modeCurrent : ""} onClick={() => { setNavOpen(false); switchMode("trading"); }}>TRADING</button>
            <button type="button" role="menuitem" onClick={() => router.push("/work")}>WORK</button>
            <button type="button" role="menuitem" onClick={() => router.push("/work?domain=FINANCE")}>FINANCE</button>
            <button type="button" role="menuitem" onClick={() => router.push("/work?domain=LIFE")}>LIFE</button>
          </div>
        ) : null}
      </div>

      <div className="ambient-identity">
        <strong>HIMIE JOHNSON VENTURES</strong>
        <span>DWIGHT // FOUNDER & OPERATOR</span>
      </div>

      <section className="ambient-center" aria-live="polite">
        <div className={`${styles.orbStage} ${active ? styles.orbStageActive : ""}`}>
          <div className="jarvis-ambient-presence">
            <JarvisPresence state={voiceState} variant="hero" label="JARVIS" />
          </div>
        </div>

        <div className={`${styles.homeInfo} ${active ? styles.homeInfoHidden : ""}`} aria-hidden={active}>
          <JarvisLocalClock variant="ambient" />
          <div className="ambient-caption">{caption}</div>
        </div>
      </section>

      <div className={`${styles.layer} ${active ? styles.layerOn : ""}`} aria-hidden={!active}>
        {mode === "trading" ? (
          <div className={fl.palette} style={{ position: "absolute", inset: 0 }}>
            <TradingCockpit floating observerDocked statusSlot={status} commandSlot={command} />
          </div>
        ) : null}
      </div>

      {active ? <JarvisDock events={events} /> : null}

      {active ? (
        <div className={styles.edgeRight}>
          <div id="jarvis-edge-observer" className={styles.edgeObserver} />
          <MiniOffice workforce={workforce} onOpen={(rect) => { setFloorOrigin(rect); setFloorOpen(true); }} />
        </div>
      ) : null}
      {floorOpen ? <FloorScene workforce={workforce} origin={floorOrigin} onClose={() => setFloorOpen(false)} /> : null}

      {active ? null : (
        <div className={styles.controls}>
          <button type="button" onClick={() => switchMode("trading")}>TRADING</button>
          <button type="button" onClick={() => router.push("/work")}>WORK</button>
          <FullscreenButton className={styles.fsHome} />
        </div>
      )}
    </main>
  );
}
