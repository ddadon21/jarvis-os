"use client";

import { X } from "lucide-react";
import { useEffect, type ReactNode } from "react";
import { createPortal } from "react-dom";
import styles from "./floating.module.css";

/**
 * A window that opens over the current screen (calendar, journal, account edit, floor,
 * settings). X, Escape or a click outside closes it.
 */
export default function JarvisOverlay({
  open,
  title,
  subtitle,
  onClose,
  children,
  wide = false,
  origin = "center",
}: {
  open: boolean;
  title: string;
  subtitle?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
  /** "bottom-left" makes the window grow out of the dock (floor view). */
  origin?: "center" | "bottom-left";
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = previous;
    };
  }, [open, onClose]);

  if (!open || typeof document === "undefined") return null;
  return createPortal(
    <div className={styles.overlayBackdrop} onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section
        className={`${styles.overlayWindow} ${wide ? styles.overlayWide : ""} ${origin === "bottom-left" ? styles.fromDock : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <header className={styles.overlayHead}>
          <div>
            <strong>{title}</strong>
            {subtitle ? <small>{subtitle}</small> : null}
          </div>
          <button type="button" className={styles.overlayClose} onClick={onClose} aria-label={`Close ${title}`}>
            <X size={16} />
          </button>
        </header>
        <div className={styles.overlayBody}>{children}</div>
      </section>
    </div>,
    document.body,
  );
}
