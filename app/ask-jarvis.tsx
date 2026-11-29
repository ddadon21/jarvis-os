"use client";

import { Send } from "lucide-react";
import { FormEvent, useState } from "react";
import { loadJarvisState } from "../lib/jarvis-state";
import styles from "./ambient/modes.module.css";

/** A quiet Ask Jarvis line: one question, the answer streams in under it. */
export default function AskJarvis({ domain, placeholder }: { domain: string; placeholder: string }) {
  const [input, setInput] = useState("");
  const [answer, setAnswer] = useState("");
  const [busy, setBusy] = useState(false);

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

  return (
    <div className={styles.ask}>
      <form className={styles.askLine} onSubmit={ask}>
        <span className={styles.askDot} aria-hidden="true" />
        <input value={input} onChange={(event) => setInput(event.target.value)} placeholder={busy ? "Jarvis is thinking…" : placeholder} aria-label="Ask Jarvis" />
        <button type="submit" aria-label="Ask" disabled={busy || !input.trim()}><Send size={15} /></button>
      </form>
      {answer ? <p className={styles.askAnswer}>{answer}</p> : null}
    </div>
  );
}
