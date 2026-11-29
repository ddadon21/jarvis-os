"use client";

import { Maximize, Minimize } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

type FsDoc = Document & { webkitFullscreenElement?: Element | null; webkitExitFullscreen?: () => Promise<void> | void };
type FsEl = HTMLElement & { webkitRequestFullscreen?: (options?: unknown) => Promise<void> | void };

function fullscreenElement() {
  const doc = document as FsDoc;
  return doc.fullscreenElement ?? doc.webkitFullscreenElement ?? null;
}

/** True browser fullscreen when the browser supports it for the page (not iPhone Safari). */
function canFullscreen() {
  const el = document.documentElement as FsEl;
  return Boolean(el.requestFullscreen || el.webkitRequestFullscreen) && document.fullscreenEnabled !== false;
}

/**
 * Fullscreen state that always matches the browser: requestFullscreen / exitFullscreen,
 * fullscreenchange (incl. Esc). Where the page can't go fullscreen (iPhone Safari), it
 * switches an honest "immersive" mode that hides nonessential JARVIS chrome instead.
 */
export function useFullscreen() {
  const [active, setActive] = useState(false);
  const [immersive, setImmersive] = useState(false);
  const [supported, setSupported] = useState(true);

  useEffect(() => {
    setSupported(canFullscreen());
    const sync = () => setActive(Boolean(fullscreenElement()));
    sync();
    setImmersive(document.documentElement.classList.contains("jarvis-immersive"));
    document.addEventListener("fullscreenchange", sync);
    document.addEventListener("webkitfullscreenchange", sync);
    const onImmersive = () => setImmersive(document.documentElement.classList.contains("jarvis-immersive"));
    window.addEventListener("jarvis:immersive", onImmersive);
    return () => {
      document.removeEventListener("fullscreenchange", sync);
      document.removeEventListener("webkitfullscreenchange", sync);
      window.removeEventListener("jarvis:immersive", onImmersive);
    };
  }, []);

  const toggle = useCallback(async () => {
    if (!canFullscreen()) {
      const on = document.documentElement.classList.toggle("jarvis-immersive");
      setImmersive(on);
      window.dispatchEvent(new CustomEvent("jarvis:immersive"));
      return;
    }
    const doc = document as FsDoc;
    try {
      if (fullscreenElement()) {
        await (doc.exitFullscreen ? doc.exitFullscreen() : doc.webkitExitFullscreen?.());
      } else {
        const el = document.documentElement as FsEl;
        if (el.requestFullscreen) await el.requestFullscreen({ navigationUI: "hide" } as FullscreenOptions).catch(() => el.requestFullscreen());
        else await el.webkitRequestFullscreen?.();
      }
    } catch {
      // The browser refused (e.g. no user gesture); state stays as the browser reports it.
    }
  }, []);

  return { active: supported ? active : immersive, supported, toggle };
}

/** Video-player style control: expand corners when windowed, collapse corners when fullscreen. */
export default function FullscreenButton({ className = "" }: { className?: string }) {
  const { active, supported, toggle } = useFullscreen();
  const label = supported ? (active ? "Exit fullscreen" : "Fullscreen") : active ? "Exit immersive mode" : "Immersive mode (this browser can't go fullscreen)";
  return (
    <button type="button" className={`jv-fs ${className}`} onClick={() => void toggle()} aria-label={label} title={label} aria-pressed={active}>
      {active ? <Minimize size={16} /> : <Maximize size={16} />}
    </button>
  );
}
