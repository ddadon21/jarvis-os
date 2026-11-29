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
  const { voiceState, caption, fullscreen, toggleFullscreen } = useJarvisVoice();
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

  const goals = useMemo(() => (
    <section>
      <h3 style={{ margin: "0 0 10px", fontSize: 10, letterSpacing: ".24em", color: "#8b8f96", fontWeight: 400 }}>GOAL READINESS</h3>
      <DomainGoals domain="TRADING" events={events as never} />
    </section>
  ), [events]);

  return (
    <main className={`ambient-shell voice-${voiceState.toLowerCase()}`}>
      <div className="ambient-grid" />
      <div className={`${styles.redRoom} ${styles.redRoomTrading} ${active ? styles.redRoomOn : ""}`} aria-hidden="true" />

      <div className={`${styles.modeMark} ${active ? styles.modeMarkOn : ""}`} aria-hidden={!active}>
        <i /> JARVIS <b>{mode === "trading" ? "TRADING" : ""}</b>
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
          <div className={`${styles.layerInner} ${fl.palette}`}>
            <TradingCockpit floating observerDocked calendarExtra={goals} />
            <AskJarvis domain="TRADING" placeholder="ASK JARVIS ABOUT YOUR TRADING" />
          </div>
        ) : null}
      </div>

      {active ? <JarvisDock events={events} /> : null}

      <div className={styles.controls}>
        {active ? (
          <button type="button" onClick={() => switchMode("home")}>HOME</button>
        ) : (
          <button type="button" onClick={() => switchMode("trading")}>TRADING</button>
        )}
        <button type="button" onClick={() => router.push("/work")}>WORK</button>
        <button type="button" onClick={() => void toggleFullscreen()}>{fullscreen ? "EXIT FULLSCREEN" : "FULLSCREEN"}</button>
      </div>
    </main>
  );
}
