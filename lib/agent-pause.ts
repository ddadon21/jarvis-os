import { readStoredJson, writeStoredJson } from "./jarvis-runtime";

/**
 * Per-agent pause (Dwight's play/pause on the Floor). A paused agent does no scheduled
 * work and runs no queued tasks; "Run now" on a specific task still works because that
 * is Dwight's explicit request. Stored durably so it survives restarts.
 */
const KEY = "paused-agents";

export async function getPausedAgents(): Promise<Set<string>> {
  const list = await readStoredJson<string[]>(KEY).catch(() => null);
  return new Set(Array.isArray(list) ? list : []);
}

export async function setAgentPaused(agentId: string, paused: boolean) {
  const current = await getPausedAgents();
  if (paused) current.add(agentId); else current.delete(agentId);
  await writeStoredJson(KEY, [...current]);
  return current;
}
