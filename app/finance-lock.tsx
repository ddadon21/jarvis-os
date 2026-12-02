"use client";

/**
 * Privacy lock over the Finances page. Unlocks with the finance passcode (checked on the
 * local JARVIS server) and locks again when the page is left, reloaded or hidden.
 */
import { Lock } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import styles from "./finance-lock.module.css";

type Phase = "CHECKING" | "SET" | "LOCKED" | "OPEN" | "UNAVAILABLE";

export default function FinanceLock({ children }: { children: ReactNode }) {
  const [phase, setPhase] = useState<Phase>("CHECKING");
  const [pin, setPin] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const hiddenDuringCheck = useRef(false);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/finance/lock", { cache: "no-store" })
      .then((response) => response.json())
      .then((body: { configured?: boolean }) => { if (!cancelled) setPhase(body.configured ? "LOCKED" : "SET"); })
      .catch(() => { if (!cancelled) setPhase("UNAVAILABLE"); });
    return () => { cancelled = true; };
  }, []);

  // Cover the page again as soon as it is hidden (app switch, tab change, phone locked).
  useEffect(() => {
    const relock = () => {
      if (!document.hidden) return;
      hiddenDuringCheck.current = true;
      setPhase((current) => (current === "OPEN" ? "LOCKED" : current));
    };
    document.addEventListener("visibilitychange", relock);
    return () => document.removeEventListener("visibilitychange", relock);
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    if (phase === "SET" && pin !== confirm) { setError("The two passcodes don't match."); return; }
    setBusy(true);
    hiddenDuringCheck.current = false;
    try {
      const response = await fetch("/api/finance/lock", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: phase === "SET" ? "set" : "unlock", pin }),
      });
      const body = (await response.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!response.ok || !body.ok) { setError(body.error ?? "Could not check the passcode."); return; }
      setPin("");
      setConfirm("");
      // If the page was hidden while the passcode was being checked, stay covered: the
      // next person to look at the screen must enter it again.
      if (document.hidden || hiddenDuringCheck.current) { setPhase("LOCKED"); return; }
      setPhase("OPEN");
    } catch {
      setError("Local JARVIS is not reachable.");
    } finally {
      setBusy(false);
    }
  }

  if (phase === "OPEN") return <>{children}</>;

  return (
    <div className={styles.cover}>
      <form className={styles.panel} onSubmit={submit}>
        <Lock size={18} aria-hidden="true" />
        <span className={styles.label}>FINANCES</span>
        <strong className={styles.title}>{phase === "SET" ? "SET A PASSCODE" : phase === "CHECKING" ? "CHECKING…" : phase === "UNAVAILABLE" ? "LOCK UNAVAILABLE" : "LOCKED"}</strong>
        {phase === "UNAVAILABLE" ? (
          <p className={styles.note}>Local JARVIS is not reachable, so Finances stay covered.</p>
        ) : phase === "CHECKING" ? null : (
          <>
            <p className={styles.note}>{phase === "SET" ? "Choose 4 to 8 digits. You'll enter them each time you open Finances." : "Enter your finance passcode."}</p>
            <input
              className={styles.input}
              type="password"
              inputMode="numeric"
              autoComplete={phase === "SET" ? "new-password" : "current-password"}
              pattern="\d{4,8}"
              maxLength={8}
              value={pin}
              onChange={(event) => setPin(event.target.value.replace(/\D/g, ""))}
              placeholder="PASSCODE"
              aria-label="Finance passcode"
              autoFocus
              required
            />
            {phase === "SET" ? (
              <input
                className={styles.input}
                type="password"
                inputMode="numeric"
                autoComplete="new-password"
                maxLength={8}
                value={confirm}
                onChange={(event) => setConfirm(event.target.value.replace(/\D/g, ""))}
                placeholder="CONFIRM"
                aria-label="Confirm finance passcode"
                required
              />
            ) : null}
            <button className={styles.button} type="submit" disabled={busy || pin.length < 4}>{busy ? "…" : phase === "SET" ? "SET PASSCODE" : "UNLOCK"}</button>
            {error ? <small className={styles.error} role="alert">{error}</small> : null}
          </>
        )}
      </form>
    </div>
  );
}
