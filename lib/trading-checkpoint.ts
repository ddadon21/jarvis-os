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
    return state.version === 1 && state.account && state.observer && Array.isArray(state.openTrades)
      && Array.isArray(state.recentTrades) ? state : null;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") console.warn("Trading lifecycle checkpoint unavailable.");
    return null;
  }
}

export async function writeTradingCheckpoint(state: TradingRuntimeState): Promise<void> {
  const path = checkpointPath();
  if (!path) return;
  const temporary = path + "." + randomUUID() + ".tmp";
  try {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(temporary, JSON.stringify(state), { flush: true, flag: "wx" });
    await rename(temporary, path);
  } catch {
    await unlink(temporary).catch(() => undefined);
    console.warn("Trading lifecycle checkpoint could not be saved.");
  }
}
