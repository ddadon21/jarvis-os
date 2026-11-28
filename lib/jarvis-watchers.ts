import { checkAnnieReplies } from "./annie-watch";
import { checkUpcomingMeetings } from "./meeting-watch";

/**
 * One-minute watchers that need to be quicker than the 15-minute workforce cycle:
 * meeting heads-ups and Annie's replies. Started once from instrumentation.ts.
 */
export function startJarvisWatchers() {
  if (process.env.JARVIS_DISABLE_WATCHERS === "1") return;
  const flag = globalThis as unknown as { __jarvisWatchers?: boolean };
  if (flag.__jarvisWatchers) return;
  flag.__jarvisWatchers = true;
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await checkUpcomingMeetings().catch((error) => console.warn("[jarvis] meeting check:", error instanceof Error ? error.message : error));
      await checkAnnieReplies().catch((error) => console.warn("[jarvis] Annie check:", error instanceof Error ? error.message : error));
    } finally {
      running = false;
    }
  };
  setTimeout(() => void tick(), 20_000);
  setInterval(() => void tick(), 60_000);
}
