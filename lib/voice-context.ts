import { getJarvisRuntimeContext } from "./jarvis-context";

/**
 * Runtime context for the voice, cached briefly so opening a voice session (and each
 * ask_jarvis call) doesn't wait on every subsystem again. 30 seconds keeps it current.
 */
const TTL_MS = 30_000;
let cached: { at: number; value: Awaited<ReturnType<typeof getJarvisRuntimeContext>> } | null = null;
let inflight: Promise<Awaited<ReturnType<typeof getJarvisRuntimeContext>>> | null = null;

export async function getVoiceRuntimeContext() {
  if (cached && Date.now() - cached.at < TTL_MS) return cached.value;
  if (!inflight) {
    inflight = getJarvisRuntimeContext()
      .then((value) => {
        cached = { at: Date.now(), value };
        return value;
      })
      .finally(() => {
        inflight = null;
      });
  }
  return inflight;
}
