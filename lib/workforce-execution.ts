import type { AgentTask } from "./jarvis-runtime";

export type WorkforceExecution = {
  taskId: string;
  agentId: string;
  title: string;
  startedAt: number;
  heartbeatAt: number;
};

const runtime = globalThis as typeof globalThis & { jarvisWorkforceExecutions?: Map<string, WorkforceExecution> };
const executions = runtime.jarvisWorkforceExecutions ??= new Map();
const HEARTBEAT_INTERVAL_MS = 10_000;

/** Local process evidence. Durable cross-worker leases belong to the task store. */
export async function trackWorkforceExecution<T>(task: Pick<AgentTask, "id" | "assignedTo" | "title">, work: () => Promise<T>): Promise<T> {
  const attempt = crypto.randomUUID();
  const now = Date.now();
  const execution = { taskId: task.id, agentId: task.assignedTo, title: task.title, startedAt: now, heartbeatAt: now };
  executions.set(attempt, execution);
  const heartbeat = setInterval(() => { execution.heartbeatAt = Date.now(); }, HEARTBEAT_INTERVAL_MS);
  heartbeat.unref();
  try {
    return await work();
  } finally {
    clearInterval(heartbeat);
    executions.delete(attempt);
  }
}

export function activeWorkforceExecutions(): WorkforceExecution[] {
  return [...executions.values()].map((execution) => ({ ...execution }));
}
