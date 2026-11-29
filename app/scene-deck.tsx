"use client";

import { ChevronDown, ChevronUp } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type MutableRefObject, type ReactNode } from "react";
import styles from "./scene-deck.module.css";

export type Scene = { id: string; label: string; content: ReactNode };

/**
 * Vertical scene system for every JARVIS mode (Trading now; Work, Finance, Life later).
 * Each scene fills the viewport and snaps into place; wheel, trackpad, arrow keys,
 * Page Up/Down and the side indicator move between scenes. The environment behind
 * (black room, orb, red light) never moves.
 */
export default function SceneDeck({ scenes, onSceneChange, goRef }: { scenes: Scene[]; onSceneChange?: (index: number) => void; /** Lets the mode jump to a scene (e.g. "plan an experience" → Explore). */ goRef?: MutableRefObject<((index: number) => void) | null> }) {
  const deck = useRef<HTMLDivElement>(null);
  const refs = useRef<Array<HTMLElement | null>>([]);
  const [active, setActive] = useState(0);

  const go = useCallback((index: number) => {
    const target = refs.current[Math.max(0, Math.min(scenes.length - 1, index))];
    target?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [scenes.length]);
  useEffect(() => { if (goRef) goRef.current = go; }, [go, goRef]);

  useEffect(() => {
    // The active scene is the one under the middle of the screen, so scenes taller than the
    // screen (Explore, Review, Account) stay sharp while you scroll through them.
    const root = deck.current;
    if (!root) return;
    let frame = 0;
    const measure = () => {
      frame = 0;
      const box = root.getBoundingClientRect();
      const mid = box.top + box.height / 2;
      const index = refs.current.findIndex((node) => {
        if (!node) return false;
        const rect = node.getBoundingClientRect();
        return rect.top <= mid && rect.bottom > mid;
      });
      if (index >= 0) setActive(index);
    };
    const onScroll = () => { if (!frame) frame = window.requestAnimationFrame(measure); };
    measure();
    root.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      root.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [scenes.length]);

  useEffect(() => { onSceneChange?.(active); }, [active, onSceneChange]);

  // Phone keyboard: stop snapping while a field is focused and keep that field in view.
  useEffect(() => {
    const root = deck.current;
    if (!root) return;
    const onFocusIn = (event: FocusEvent) => {
      const field = event.target as HTMLElement;
      if (!field.matches("input, textarea, select")) return;
      root.classList.add(styles.noSnap);
      window.setTimeout(() => field.scrollIntoView({ block: "center", behavior: "smooth" }), 280);
    };
    const onFocusOut = () => root.classList.remove(styles.noSnap);
    root.addEventListener("focusin", onFocusIn);
    root.addEventListener("focusout", onFocusOut);
    return () => { root.removeEventListener("focusin", onFocusIn); root.removeEventListener("focusout", onFocusOut); };
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.closest("input, textarea, select, [contenteditable=true]") || target.closest("[role=dialog]"))) return;
      if (event.key === "ArrowDown" || event.key === "PageDown") { event.preventDefault(); go(active + 1); }
      if (event.key === "ArrowUp" || event.key === "PageUp") { event.preventDefault(); go(active - 1); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, go]);

  return (
    <div className={styles.deck} ref={deck}>
      {scenes.map((scene, index) => (
        <section
          key={scene.id}
          ref={(node) => { refs.current[index] = node; }}
          data-index={index}
          className={`${styles.scene} ${index === active ? styles.sceneActive : styles.sceneIdle}`}
          aria-label={scene.label}
          aria-current={index === active ? "true" : undefined}
        >
          <div className={styles.sceneInner}>{scene.content}</div>
        </section>
      ))}

      <nav className={styles.indicator} aria-label="Scenes">
        {scenes.map((scene, index) => (
          <button key={scene.id} type="button" className={index === active ? styles.dotActive : styles.dot} onClick={() => go(index)} aria-label={scene.label} aria-current={index === active ? "true" : undefined}>
            <span className={styles.dotLabel}>{String(index + 1).padStart(2, "0")} · {scene.label}</span>
          </button>
        ))}
      </nav>

      <div className={styles.arrows}>
        {active > 0 ? <button type="button" onClick={() => go(active - 1)} aria-label={`Up to ${scenes[active - 1].label}`}><ChevronUp size={16} /></button> : null}
        {active < scenes.length - 1 ? (
          <button type="button" onClick={() => go(active + 1)} aria-label={`Down to ${scenes[active + 1].label}`}>
            <span>{scenes[active + 1].label}</span><ChevronDown size={16} />
          </button>
        ) : null}
      </div>
    </div>
  );
}
