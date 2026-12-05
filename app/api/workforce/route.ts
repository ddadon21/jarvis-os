import { getPausedAgents, setAgentPaused } from "../../../lib/agent-pause";
import { requestIsOwner } from "../../../lib/owner-auth";
import { addWorkforceTask, decideWorkforceTask, getOrSeedWorkforceState, runWorkforceCycle, runWorkforceTaskNow } from "../../../lib/jarvis-workforce";
import { getRecentEvents, isAgentId, type AgentId, type AgentPermission, type AgentTaskPriority, type RuntimeDomain } from "../../../lib/jarvis-runtime";
import { activeWorkforceExecutions } from "../../../lib/workforce-execution";

export const runtime = "nodejs";
export const maxDuration = 300;

type WorkforceBody = {
  action?: "RUN_CYCLE" | "ADD_TASK" | "DECIDE" | "RUN_TASK" | "PAUSE_AGENT" | "RESUME_AGENT";
  agentId?: string;
  taskId?: string;
  decision?: "APPROVED" | "DENIED";
  reason?: string;
  title?: string;
  domain?: RuntimeDomain;
  assignedTo?: AgentId;
  priority?: AgentTaskPriority;
  permissionRequired?: AgentPermission;
  objectiveId?: string | null;
};

export async function GET() {
  const [state, recentEvents, paused] = await Promise.all([
    getOrSeedWorkforceState(),
    getRecentEvents(),
    getPausedAgents(),
  ]);
  const executions = activeWorkforceExecutions();
  return Response.json({
    ok: true,
    workforce: state,
    pausedAgents: [...paused],
    executions,
    servedAt: Date.now(),
    recentEvents: recentEvents.slice(0, 24),
    counts: {
      agents: state.agents.length,
      activeObjectives: state.objectives.filter((objective) => objective.status === "ACTIVE").length,
      queuedTasks: (state.tasks ?? []).filter((task) => task.status === "QUEUED").length,
      runningTasks: new Set(executions.map((execution) => execution.taskId)).size,
      blockedTasks: (state.tasks ?? []).filter((task) => ["BLOCKED", "FAILED", "WAITING_APPROVAL"].includes(task.status)).length,
    },
  }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  if (!isAuthorized(request)) {
    return Response.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  const body = (await request.json().catch(() => ({}))) as WorkforceBody;

  if (body.action === "PAUSE_AGENT" || body.action === "RESUME_AGENT") {
    if (!isAgentId(body.agentId)) return Response.json({ ok: false, error: "Unknown agent." }, { status: 400 });
    const paused = await setAgentPaused(body.agentId, body.action === "PAUSE_AGENT");
    return Response.json({ ok: true, pausedAgents: [...paused] });
  }

  if (body.action === "RUN_CYCLE") {
    const workforce = await runWorkforceCycle();
    return Response.json({ ok: true, workforce });
  }

  if (body.action === "ADD_TASK") {
    const title = typeof body.title === "string" ? body.title.trim() : "";
    if (!title) return Response.json({ ok: false, error: "title is required" }, { status: 400 });

    const task = await addWorkforceTask({
      title,
      domain: body.domain,
      assignedTo: isAgentId(body.assignedTo) ? body.assignedTo : undefined,
      priority: body.priority,
      permissionRequired: body.permissionRequired,
      objectiveId: body.objectiveId,
      source: "jarvis.workforce.ui",
    });
    return Response.json({ ok: true, task });
  }

  if (body.action === "DECIDE") {
    if (!body.taskId || (body.decision !== "APPROVED" && body.decision !== "DENIED")) {
      return Response.json({ ok: false, error: "taskId and decision (APPROVED|DENIED) are required" }, { status: 400 });
    }
    const task = await decideWorkforceTask(body.taskId, body.decision, body.reason ?? null);
    if (!task) return Response.json({ ok: false, error: "Task is not waiting for approval." }, { status: 409 });
    return Response.json({ ok: true, task });
  }

  if (body.action === "RUN_TASK") {
    if (!body.taskId) return Response.json({ ok: false, error: "taskId is required" }, { status: 400 });
    const task = await runWorkforceTaskNow(body.taskId);
    if (!task) return Response.json({ ok: false, error: "Task cannot run now (not queued, or needs approval)." }, { status: 409 });
    return Response.json({ ok: true, task });
  }

  return Response.json({ ok: false, error: "Unsupported workforce action" }, { status: 400 });
}

function isAuthorized(request: Request) {
  // Middleware verified the owner session or an automation secret.
  return requestIsOwner(request);
}
