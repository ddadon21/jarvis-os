import { agentModel } from "../../../../lib/jarvis-models";
import { durableConfigured, durableContext, getLastWorkspaceError, supabaseServerUrl } from "../../../../lib/jarvis-db";
import { getLastDurableWrite, getWorkforceState } from "../../../../lib/jarvis-runtime";
import { getLocalAgentPresence } from "../../../../lib/trading-device-link";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Light = { state: "ONLINE" | "OFFLINE" | "DEGRADED"; detail: string };

/**
 * One honest status line per dependency, for the local launcher and the floor.
 * Reports only what it measured; never returns secret values.
 */
export async function GET() {
  const checkedAt = new Date().toISOString();

  // Database: configured, reachable, and the last snapshot save did not fail.
  let database: Light;
  if (!durableConfigured()) {
    database = { state: "OFFLINE", detail: "No Supabase server key in .env.local: nothing is saved across restarts." };
  } else {
    const ctx = await durableContext().catch(() => null);
    const lastWrite = getLastDurableWrite();
    if (!ctx) {
      const host = supabaseServerUrl().replace(/^https?:\/\//, "");
      database = { state: "OFFLINE", detail: `${host}: ${getLastWorkspaceError() ?? "primary workspace could not be reached."}` };
    }
    else if (lastWrite && !lastWrite.ok) database = { state: "DEGRADED", detail: `Reachable, but the last save failed: ${lastWrite.error}` };
    else database = { state: "ONLINE", detail: "Supabase reachable; state is saved across restarts." };
  }

  // AI model: a provider key is present (no paid call is made here).
  const model = agentModel();
  const aiModel: Light = model
    ? { state: "ONLINE", detail: `${model.provider} ${model.id} configured (key present; not test-called).` }
    : { state: "OFFLINE", detail: "No ANTHROPIC_API_KEY or OPENAI_API_KEY: agents cannot think; only plain-code checks run." };

  // Workflow engine: the 15-minute loop has completed a cycle recently.
  const workforce = await getWorkforceState().catch(() => null);
  const cadence = workforce?.autonomy?.cadenceMinutes ?? 15;
  const lastCycleMs = workforce?.lastCycleAt ? Date.parse(workforce.lastCycleAt) : NaN;
  const ageMin = Number.isFinite(lastCycleMs) ? Math.round((Date.now() - lastCycleMs) / 60_000) : null;
  const enabled = workforce?.autonomy?.enabled === true;
  let workflow: Light;
  if (!enabled) {
    workflow = {
      state: "OFFLINE",
      detail: ageMin === null
        ? "24/7 loop is off and no cycle has run. Press START 24/7 on the Workforce page."
        : `24/7 loop is off (last cycle ${ageMin} min ago). Press START 24/7 on the Workforce page.`,
    };
  } else if (ageMin === null) workflow = { state: "DEGRADED", detail: "START pressed, but no cycle has completed yet. Check the JARVIS APP window for errors." };
  else if (ageMin <= cadence + 3) workflow = { state: "ONLINE", detail: `24/7 loop on; last cycle ${ageMin} min ago.` };
  else workflow = { state: "DEGRADED", detail: `24/7 loop on, but the last cycle was ${ageMin} min ago (expected every ${cadence} min). Restart JARVIS with the launcher to resume the loop.` };

  // Local Agent / Observer and Claude Code on this PC (reported by the agent's heartbeat).
  const presence = await getLocalAgentPresence().catch(() => null);
  const localAgent: Light = !presence
    ? { state: "OFFLINE", detail: "No heartbeat yet. Open the Observer and set its server address to http://localhost:3000." }
    : presence.online
      ? { state: "ONLINE", detail: `${presence.deviceName ?? "PC"} · Observer ${presence.observerVersion ?? "unknown"}.` }
      : { state: "OFFLINE", detail: `Paired, last heartbeat ${presence.lastHeartbeatAt ?? "never"}.` };
  const claudeCode: Light = presence?.claudeCli
    ? { state: "ONLINE", detail: "Local Agent reports Claude Code CLI installed." }
    : { state: "OFFLINE", detail: presence ? "Local Agent does not report Claude Code CLI." : "Unknown until the Local Agent connects." };

  return Response.json(
    {
      checkedAt,
      app: { state: "ONLINE", detail: "Next.js server answering." } satisfies Light,
      database,
      aiModel,
      workflow,
      localAgent,
      claudeCode,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
