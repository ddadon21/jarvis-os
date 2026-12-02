import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, join } from "node:path";
import type { TradingRuntimeState } from "./trading-runtime";

function checkpointPath() {
  if (process.env.VERCEL) return null;
  const directory = process.env.JARVIS_TRADING_CHECKPOINT_DIR;
  if (directory && isAbsolute(directory)) return join(directory, "server-lifecycle.json");
  if (!process.env.LOCALAPPDATA || process.platform !== "win32") return null;
  return join(process.env.LOCALAPPDATA, "JarvisObserver", "server-lifecycle.json");
}

export async function readTradingCheckpoint(): Promise<TradingRuntimeState | null> {
  const path = checkpointPath();
  if (!path) return null;
  try {
    const state = JSON.parse(await readFile(path, "utf8")) as TradingRuntimeState;
    // Stage 04: every commit is checkpointed (including states without an observer yet),
    // so the authority revision survives restarts.
    return state.version === 1 && state.account && Array.isArray(state.openTrades)
      && Array.isArray(state.recentTrades) ? state : null;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") console.warn("Trading lifecycle checkpoint unavailable.");
    return null;
  }
}

/**
 * Saves the checkpoint atomically. Returns "SAVED", "NOT_CONFIGURED" (no durable path on
 * this host) or "FAILED", so the caller can report a durability failure instead of
 * silently publishing a revision that would be lost on restart.
 */
export async function writeTradingCheckpoint(state: TradingRuntimeState): Promise<"SAVED" | "NOT_CONFIGURED" | "FAILED"> {
  const path = checkpointPath();
  if (!path) return "NOT_CONFIGURED";
  const temporary = path + "." + randomUUID() + ".tmp";
  try {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(temporary, JSON.stringify(state), { flush: true, flag: "wx" });
    await rename(temporary, path);
    return "SAVED";
  } catch {
    await unlink(temporary).catch(() => undefined);
    console.warn("Trading lifecycle checkpoint could not be saved.");
    return "FAILED";
  }
}
