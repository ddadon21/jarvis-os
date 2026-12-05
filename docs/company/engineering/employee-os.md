# Employee operating system: design plan

**Status:** initial registry and task-lease migration tested in isolated development. Runtime adoption and production migration require separate review and approval.
**Goal:** adding an employee means registering it (role, department, skills, tools, budget, schedule), not building a new system. Execution is durable and observable. The Floor shows only real work.

## 1. What exists today (keep and migrate, don't rebuild)
- Three agents (`SUPERVISOR`, `TRADING_OBSERVER`, `DEAL_FINDER`) with role prompts and tool scoping (`lib/workforce-agents.ts`), permission ceilings (`lib/jarvis-core.ts`), state and tasks inside a runtime JSON snapshot (`lib/jarvis-runtime.ts` → `jarvis_state_snapshots`).
- A 24/7 loop (`workflows/jarvis-workforce-loop.ts`), approvals (`jarvis_approvals`), memory facts, runtime events, model routing (`lib/jarvis-models.ts`), and the Floor UI.
- **Gap:** tasks live inside one JSON snapshot. That means no leases, attempts, dead-letter, dependencies, idempotency, per-employee cost, or performance history. A snapshot overwrite can lose work.

### Workforce environment baseline, December 4–5

`app/mini-office.tsx` and `app/floor-scene.tsx` share the isometric SVG/CSS workstation in `app/agent-figure.tsx`. `/workforce` also has an interactive top-down SVG map in `app/agents-floor.tsx`. The repo has no WebGL scene engine, rigged character models, GLB workstation assets, or 3D camera to extend. The existing views already provide stable employee selection, a desktop panel, and a mobile sheet. Keep them available as the lightweight view and fallback during future 3D work.

All three surfaces now read task execution evidence from `/api/workforce` through the shared state reader. The current source is the running JARVIS Node process, so only a fresh in-process model attempt can activate a workstation. Missing or stale proof is unverified. The read path issues no start, stop, or resume commands. This covers the existing Windows server deployment model. It does not grant a durable lease or imply that another worker host has stopped. The durable task store must supply cross-worker proof before the same standard can be used for a distributed runtime.

For the 3D blockout, first map the three existing operational identities to stable workstations. Keep planned departments and roles visibly inactive. Preserve the Home orb, keyboard controls, and mobile sheet. Establish interaction, memory, and loading baselines on representative hardware before selecting production assets or a rendering engine.

## 2. Data model (Supabase)

The [initial migration](../../../supabase/migrations/20261205011807_hjv_workforce_registry.sql) creates workspace-scoped departments, employees and tasks. It seeds only the three existing primary-workspace identities, retaining their permissions and identifiers. Existing task snapshots and schedules require an explicit cutover. The migration does not backfill them. Browser roles cannot read or write these tables or invoke worker functions.

Task intake has a database-enforced workspace idempotency key. A worker claims eligible internal work with a bounded lease and a unique token. The old token cannot renew, fail or submit an attempt after expiry or takeover. Failure is terminal by default. For explicitly retryable work, the service can request a bounded delay within the task's attempt limit. Submitted output enters `REVIEWING`; a separate reviewer workflow must still be connected. The SQL functions are available to the trusted server role. A remote worker must use a scoped server adapter and must not receive that role's key.

Verification used the [isolated database suite](../../../tests/workforce-registry-postgres.integration.mjs), including a database close/reopen while a lease was active. A separate PostgreSQL 17.5 test kept one claim transaction open while a second connection claimed a different task under a 1.5-second statement timeout. Neither worker could claim the other's task. The next isolated integration needs to exercise the existing Snapshot-to-task mapping, authorized worker adapter, approval linkage, and side-effect idempotency before proposing a cutover.

| Table | Contents |
|---|---|
| `hjv_departments` | id, name, mission, owner employee |
| `hjv_employees` | id (keeps `SUPERVISOR`, `TRADING_OBSERVER`, `DEAL_FINDER`), display name, department, role, mission, status, authority level, schedule, model policy, monthly budget, known limitations |
| `hjv_capabilities` | tools/integrations with state VERIFIED/CONFIGURED/DEGRADED (mirrors `docs/company/capability-registry.md`) |
| `hjv_employee_capabilities` | which employee may use which tool, read/write |
| `hjv_skills` | versioned procedures (purpose, inputs, steps, validation, outputs, failure conditions, escalation, permissions); linked to repo skill files |
| `hjv_tasks` | id, objective, employee, priority, dependencies, deadline, required output, status (IDLE/ASSIGNED/WORKING/WAITING/BLOCKED/REVIEWING/AWAITING_APPROVAL/COMPLETED/FAILED/PAUSED), attempts, max_attempts, lease_owner, lease_expires_at, idempotency_key, approval_required, outcome |
| `hjv_task_events` | append-only log: claimed, heartbeat, tool call, evidence, error, verification, approval, completion |
| `hjv_evidence` | files/links/records a task produced, with source and hash |
| `hjv_costs` | per task: model, tokens, dollars (from provider usage), duration |
| `hjv_reviews` | performance and verification results per task/employee |
| `jarvis_approvals` | existing; extended with task_id |

## 3. Execution
- **Worker loop:**
  1. Claim the next runnable task with an atomic lease (`update … where lease_expires_at < now() returning`).
  2. Heartbeat every 30 s.
  3. Run the skill.
  4. Write evidence and costs.
  5. Release the lease.
- An expired lease is reclaimable only while an attempt remains. A later claim pass marks an exhausted attempt failed. Automatic alerts and a dead-letter review interface are pending.
- **Idempotency:** each side effect (email draft, sheet write, Supabase insert) carries the task's idempotency key, so retries never duplicate.
- **Budgets:**
  - The employee's monthly budget, and a per-task cap, are checked before each model call.
  - Over budget → deterministic fallback or AWAITING_APPROVAL.
- **Approvals:** actions in the Constitution's reserved list are never executed by a worker; they create an approval record and wait.
- **Model routing:** the existing `lib/jarvis-models.ts`, extended with a per-employee policy (cheap/fast vs. deep). Deterministic skills declare "no model".
- **Placement:** workers run on the always-on host; PC-only skills are claimed only by the PC device agent (`requires_device = 'dwight-pc'`).

## 4. Chief of Staff
- **What it is:** `SUPERVISOR` with an expanded skill set: decompose objectives into tasks, assign by capability, watch deadlines and blocked tasks, verify evidence before marking COMPLETED, and produce daily and weekly reports from the tables (numbers computed, narrative by model).
- **What it cannot do:** approve its own reserved actions, or mark work done without evidence.

## 5. Floor
Reads `hjv_employees`, `hjv_tasks` and `hjv_task_events` only. An employee animates "working" only while it holds a live lease with a heartbeat younger than 60 s. Navigation and clicks never affect execution.

## 6. Continuous improvement
- Employees may open IMPROVEMENT tasks (recurring failure, slow step, cost spike) with evidence.
- Experiments run as isolated challengers (e.g. a new scoring version on past batches).
- Adoption requires a review record plus founder approval for anything in production.
- Lessons are written to semantic/procedural memory (Supabase plus an Obsidian note), linked to the evidence.

## 7. Phases and acceptance criteria
| Phase | Delivers | Accepted when |
|---|---|---|
| D1 | Tables + migration of the 3 existing agents (no behavior change) | Existing loop runs unchanged; tasks visible in `hjv_tasks`; a task survives a server restart and a browser close |
| D2 | Leases, heartbeats, retries, dead-letter, idempotency | Kill a worker mid-task → another resumes; a retried task produces no duplicate side effects |
| D3 | Budgets + cost tracking + approvals link | Over-budget task falls back or waits; cost report per employee |
| D4 | Chief of Staff delegation + daily report from records | One week of daily reports with every number traceable to a record |
| D5 | Floor bound to real tasks | No animation without a live lease (tested) |

## 8. Cost, risks, recovery
- **Cost:** Supabase usage (small), worker host (see runtime-independence §4), model API spend under budgets.
- **Risks:** migration loses snapshot tasks (mitigate: dual-write period, reconciliation); runaway retries (max attempts + dead-letter); model cost spikes (budgets).
- **Recovery:** tables are append-mostly; the snapshot path stays as a fallback until D2 is accepted.
