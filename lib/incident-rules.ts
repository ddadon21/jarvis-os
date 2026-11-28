/**
 * Supervisor status rules (pure, tested).
 * INCIDENT = something broke: an agent errored this cycle, a check crashed, storage stopped answering.
 * NEEDS SETUP = something was never configured. Setup gaps never turn the Supervisor red.
 */

/** Real breakage only: agents that errored this cycle (other than the Supervisor) and checks that saw something fail. */
export function supervisorIncidents(
  agents: Array<{ id: string; status: string; lastResult: string }>,
  checks: Array<{ incidents: string[] }>,
) {
  const agentIncidents = agents
    .filter((agent) => agent.id !== "SUPERVISOR" && agent.status === "ERROR")
    .map((agent) => `${agent.id.replace(/_/g, " ")} failed: ${agent.lastResult.split("\n")[0].slice(0, 200)}`);
  return [...new Set([...agentIncidents, ...checks.flatMap((check) => check.incidents)])];
}


/** Findings that are setup gaps, not breakage. */
export function setupItems(checks: Array<{ findings: string[]; incidents: string[] }>) {
  return [...new Set(checks.flatMap((check) => check.findings.filter((finding) => !check.incidents.includes(finding))))];
}

/**
 * Protected work that ran anyway. A task Dwight denied ends CANCELLED and is not a violation;
 * neither is one he approved (its governance becomes USER_AUTHORIZED).
 */
export function isGovernanceViolation(task: { status: string; governance?: { action: string } | null }) {
  const action = task.governance?.action;
  if (action === "BLOCKED") return !["BLOCKED", "FAILED", "CANCELLED"].includes(task.status);
  if (action === "WAIT_FOR_DWIGHT") return !["WAITING_APPROVAL", "BLOCKED", "FAILED", "CANCELLED"].includes(task.status);
  return false;
}
