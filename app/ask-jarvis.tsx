"use client";

import { Send, X } from "lucide-react";
import { FormEvent, useEffect, useRef, useState } from "react";
import { loadJarvisState } from "../lib/jarvis-state";
import styles from "./ambient/modes.module.css";

/**
 * JARVIS command access. Resting: "● JARVIS" (the dot is Jarvis's live presence).
 * Click: expands into a command line; the answer streams in beneath it.
 */
export default function AskJarvis({ domain, placeholder }: { domain: string; placeholder: string }) {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const [answer, setAnswer] = useState("");
  const [busy, setBusy] = useState(false);
  const field = useRef<HTMLInputElement>(null);

  useEffect(() => { if (open) field.current?.focus(); }, [open]);

  async function ask(event: FormEvent) {
    event.preventDefault();
    const question = input.trim();
    if (!question || busy) return;
    setBusy(true);
    setAnswer("");
    try {
      const state = loadJarvisState();
      const response = await fetch("/api/chat/stream", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: [...state.messages.slice(-6).map(({ role, content }) => ({ role, content })), { role: "user", content: question }],
          activeDomain: domain,
          goals: state.goals,
          memories: state.memories.slice(-24).map(({ domain: d, fact }) => ({ domain: d, fact })),
        }),
      });
      if (!response.ok || !response.body) throw new Error("unavailable");
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let text = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let cut = buffer.indexOf("\n\n");
        while (cut >= 0) {
          const block = buffer.slice(0, cut);
          buffer = buffer.slice(cut + 2);
          const name = block.match(/^event:\s*(.+)$/m)?.[1]?.trim();
          const data = block.split("\n").filter((line) => line.startsWith("data:")).map((line) => line.slice(5).trim()).join("");
          if (data) {
            try {
              const payload = JSON.parse(data) as { text?: string; message?: string };
              if (name === "delta" && payload.text) { text += payload.text; setAnswer(text); }
              if (name === "error" && !text) setAnswer(payload.message ?? "Jarvis couldn't answer that.");
            } catch { /* ignore partial metadata */ }
          }
          cut = buffer.indexOf("\n\n");
        }
      }
      setInput("");
    } catch {
      setAnswer("Jarvis couldn't answer right now.");
    } finally {
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <button type="button" className={styles.commandRest} onClick={() => setOpen(true)} aria-label="Open JARVIS command">
        <span className={styles.askDot} aria-hidden="true" /> JARVIS
      </button>
    );
  }

  return (
    <div className={`${styles.ask} ${styles.askOpen}`}>
      <form className={styles.askLine} onSubmit={ask}>
        <span className={styles.askDot} aria-hidden="true" />
        <input ref={field} value={input} onChange={(event) => setInput(event.target.value)} onKeyDown={(event) => { if (event.key === "Escape") { setOpen(false); setAnswer(""); } }} placeholder={busy ? "Jarvis is thinking…" : placeholder} aria-label="JARVIS command" />
        <button type="submit" aria-label="Send" disabled={busy || !input.trim()}><Send size={15} /></button>
        <button type="button" aria-label="Close" onClick={() => { setOpen(false); setAnswer(""); }}><X size={15} /></button>
      </form>
      {answer ? <p className={styles.askAnswer}>{answer}</p> : null}
    </div>
  );
}
