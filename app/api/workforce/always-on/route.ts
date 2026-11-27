import { requestIsOwner } from "../../../../lib/owner-auth";
import { start } from "workflow/api";
import { getOrSeedWorkforceState } from "../../../../lib/jarvis-workforce";
import { appendRuntimeEvent, createRuntimeEvent, setWorkforceState } from "../../../../lib/jarvis-runtime";
import { jarvisWorkforceLoop } from "../../../../workflows/jarvis-workforce-loop";

export const runtime = "nodejs";

type Body = { action?: "START" | "STOP" | "RESUME"; cadenceMinutes?: number };

export async function GET() {
  const workforce = await getOrSeedWorkforceState();
  return Response.json({
    ok: true,
    autonomy: workforce.autonomy ?? {
      enabled: false,
      runId: null,
      startedAt: null,
      cadenceMinutes: 15,
      loopToken: null,
    },
    lastCycleAt: workforce.lastCycleAt,
    status: workforce.status,
  });
}

export async function POST(request: Request) {
  if (!isAuthorized(request)) {
    return Response.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  const body = (await request.json().catch(() => ({}))) as Body;
  const action = body.action ?? "START";
  const workforce = await getOrSeedWorkforceState();
  const requestedCadence = action === "RESUME" ? workforce.autonomy?.cadenceMinutes : body.cadenceMinutes;
  const cadenceMinutes = Math.min(240, Math.max(15, Math.floor(requestedCadence ?? 15)));

  if (action === "STOP") {
    const next = {
      ...workforce,
      status: "STARTING" as const,
      agents: workforce.agents.map((agent) => ({
        ...agent,
        status: "IDLE" as const,
        currentWork: "Off duty in the Ready Bay. Awaiting the next workforce start.",
      })),
      autonomy: {
        enabled: false,
        runId: workforce.autonomy?.runId ?? null,
        startedAt: workforce.autonomy?.startedAt ?? null,
        cadenceMinutes: workforce.autonomy?.cadenceMinutes ?? cadenceMinutes,
        loopToken: workforce.autonomy?.loopToken ?? null,
      },
    };
    await setWorkforceState(next);
    await appendRuntimeEvent(createRuntimeEvent({
      type: "workforce.shift_paused",
      domain: "CORE",
      source: "jarvis.workforce.control",
      importance: "NORMAL",
      summary: "Himie Johnson Ventures workforce paused by Dwight. Agents returned to the Ready Bay and will remain off duty until restarted.",
    }));
    return Response.json({
      ok: true,
      autonomy: next.autonomy,
      note: "The durable workforce will stop at its next checkpoint.",
    });
  }

  // RESUME: after a server restart the old durable run is gone even though the
  // switch is still on. Start a fresh run; a new loop token makes any old run exit.
  if (action === "RESUME" && !workforce.autonomy?.enabled) {
    return Response.json({ ok: true, resumed: false, note: "24/7 loop is switched off; nothing to resume." });
  }
  if (action === "START" && workforce.autonomy?.enabled && workforce.autonomy.runId) {
    return Response.json({ ok: true, autonomy: workforce.autonomy, alreadyRunning: true });
  }

  const loopToken = crypto.randomUUID();
  const now = new Date().toISOString();

  // Persist the operating intent before the durable workflow starts. This
  // prevents the first heartbeat from racing the START write and mistaking the
  // workforce for paused.
  const starting = {
    ...workforce,
    autonomy: {
      enabled: true,
      runId: null,
      startedAt: now,
      cadenceMinutes,
      loopToken,
    },
  };
  await setWorkforceState(starting);

  try {
    const run = await start(jarvisWorkforceLoop, [cadenceMinutes, loopToken]);
    const next = {
      ...starting,
      autonomy: {
        ...starting.autonomy,
        runId: run.runId,
      },
    };
    await setWorkforceState(next);
    await appendRuntimeEvent(createRuntimeEvent({
      type: "workforce.shift_started",
      domain: "CORE",
      source: "jarvis.workforce.control",
      importance: "IMPORTANT",
      summary: action === "RESUME"
        ? "JARVIS restarted: the 24/7 workforce loop resumed automatically."
        : "Himie Johnson Ventures workforce started. Agents are on duty on a 15-minute operating cycle and remain active until Dwight pauses the team.",
    }));

    return Response.json({
      ok: true,
      autonomy: next.autonomy,
      resumed: action === "RESUME",
      note: action === "RESUME" ? "24/7 loop resumed." : "Durable JARVIS workforce started.",
    });
  } catch (error) {
    const failed = {
      ...starting,
      status: "DEGRADED" as const,
      agents: starting.agents.map((agent) => ({
        ...agent,
        status: "IDLE" as const,
        currentWork: "Ready Bay standby. Durable workforce start did not complete.",
      })),
      autonomy: {
        ...starting.autonomy,
        enabled: false,
        runId: null,
      },
    };
    await setWorkforceState(failed);
    console.error("Durable workforce start failed", error);
    return Response.json({ ok: false, error: "Could not start durable workforce." }, { status: 502 });
  }
}

function isAuthorized(request: Request) {
  // Middleware verified the owner session or an automation secret.
  return requestIsOwner(request);
}
