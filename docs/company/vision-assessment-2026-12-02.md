# HJV Master Directive: assessment against the existing system

**Date:** 2026-12-02 · **Author:** Claude Code (engineering) · **Status:** proposal for founder review; nothing here is approved policy.
**Inputs:** [master directive](directives/2026-12-02-master-directive.md), [Constitution](constitution.md), [Executive Operating Agreement](executive-operating-agreement.md), SOP-001 to SOP-006, [operating structure](operating-structure.md), [Observer handover](../trading/observer-handover.md), the repository at `development/hjv-observer-stage04` (`9cc9d64`).
**Evidence rule:** every "exists" below names the file that implements it. "Verified" means exercised in this session or in a test; "configured" means code or credentials exist but the behavior was not exercised; "proposed" means it does not exist.

---

## 1. Summary

The directive is consistent with the Constitution's authority chain (Founder → Constitution → JARVIS → GPT + Claude → workforce → tools) and its truth standard. It does not need to replace any existing document; it adds a long-term destination, an org design and a roadmap. Five findings matter before any further engineering:

1. **Environment separation is currently broken.** Dwight's PC is checked out on `development/hjv-observer-stage04`, so that branch is now production: anything pushed there reaches live JARVIS on the next launcher start. It also now carries non-Observer work (calendar privacy, finance lock, lead-skill fix). This must be fixed first (Roadmap 0.1).
2. **The revenue operation has a single point of failure on Claude usage.** Both PC lead steps run `claude -p`, and the 5:47/7:54 cloud steps run inside one Claude session. When the usage limit is reached, the operation silently stops (Nov 30 to Dec 1). Much of that work is deterministic and should not need a language model (§6).
3. **Company data lives in a vendor tool.** The master lead sheet is a Claude artifact reachable only through the Claude Docs connector. That conflicts with the directive's §30 (company-owned, portable knowledge) and means no JARVIS runtime employee can read it.
4. **Stage 04 is already implemented, and has effectively been released.** The directive (§14, §32) treats it as pending. It was built, reviewed and fixed on the development branch (`2b2fbd9`, `fc5dba1`), and the PC now runs it. What remains is Stage 05/06: a formal release record and live read-only validation.
5. **Vercel is still in the runtime architecture** in three places, despite being "historical": Observer chart vision uses the Vercel AI Gateway (`lib/jarvis-models.ts` `gatewayVision`, `AI_GATEWAY_API_KEY`); the runtime cache wraps `@vercel/functions` (`lib/runtime-cache.ts`); the 24/7 workforce loop uses the `workflow` package (`workflows/jarvis-workforce-loop.ts`). All three work locally today. Removing them is optional, and none needs Vercel hosting.

---

## 2. Capability map: exists / partial / missing

### 2.1 Exists (implemented, evidence in repo)
| Directive area | What exists | Where |
|---|---|---|
| Founder authority, truth standard, reserved actions | Constitution v1.0, Executive Agreement, 6 SOPs | `docs/company/` |
| GPT ↔ Claude executive sessions (recommendation-only, creator ≠ approver) | Implemented with decision parsing and adjudication | `lib/executive-session.ts`, `lib/executive-decision.ts`, `lib/hjv-constitution.ts` |
| Three persistent workforce agents | `SUPERVISOR`, `TRADING_OBSERVER`, `DEAL_FINDER` (displayed "Lead Generator"), tool-scoped, evidence transcripts | `lib/jarvis-runtime.ts` (`AGENT_IDS`), `lib/workforce-agents.ts`, `lib/jarvis-workforce.ts` |
| 24/7 workforce loop | Durable loop with token, cadence, pause | `workflows/jarvis-workforce-loop.ts`; launcher "WORKFLOW ENGINE" |
| Approvals | Approval records (workforce task, desktop action) | `lib/approvals.ts`, table `jarvis_approvals` |
| Memory facts and vault search | Fact store with safety filter, recall, archive; Obsidian vault notes | `lib/jarvis-memory.ts`, tables `jarvis_memory_facts`, `jarvis_vault_notes`, `lib/obsidian-*` |
| Integration registry (state per integration) | 9 integrations with CONNECTED/READY/NEEDS_SETUP/DEGRADED states | `lib/jarvis-integration-registry.ts` |
| Model routing | Per-role model choice, env overrides, local (Ollama) option | `lib/jarvis-models.ts` |
| Observer Stages 01–04 | Journal integrity, financial integrity, lifecycle, authoritative sync | `desktop/JarvisObserver/*`, `lib/trading-*`, `lib/trading-authority.ts`, tests |
| Trading research pipeline (DEVIANT) | Dataset, features, tree model, evaluation, Pine generation, arrow backtests; immutable baseline Pine | `lib/learning/*`, `trading/indicators/`, tables `trading_model_versions`, `trading_signals`, `trading_bars` |
| Lead pipeline | Daily tabs, enrichment, grading, comps, draft-only delivery, outcomes, per-closing revenue model | `leadgen/PLAYBOOK.md`, `lib/lead-workflow.ts`, `lib/annie-*.ts`, skills `nightly-lead-run`, `fsbo-enrich` |
| Legal-notice lead worker (no AI) | Python parser for Gwinnett notices | `leadgen/__main__.py`, `leadgen/notices.py` |
| Notifications | ntfy, Gmail, Twilio code paths with rules and dedupe | `lib/notify.ts`, `lib/notify-rules.ts` |
| Owner auth | Passcode gate, 1-year sliding session, automation secrets | `lib/owner-auth.ts`, `middleware.ts` |
| Device bridge | Desktop command queue, device pairing, Observer link | `lib/trading-device-link.ts`, tables `jarvis_devices`, `jarvis_device_commands` |
| Email guard and typecheck hooks | Enforced by Claude Code hooks | `.claude/settings.json`, `.claude/hooks/` |
| Visual system | One environment, scene deck, modes, Floor, mini workforce | `app/ambient/page.tsx`, `app/scene-deck.tsx`, `app/agents-floor.tsx` |

### 2.2 Partial
| Directive area | What's there | What's missing |
|---|---|---|
| Employee registry (§08) | 3 agents with role prompts, permission ceilings, state | No registry record with department, mission, skills, schedule, cost, performance, limitations; agents are hard-coded |
| Durable tasks (§08) | `AgentTask` with status/priority in a runtime snapshot (`jarvis_state_snapshots`) | No task table, leases, attempts, dead-letter, dependencies or idempotency keys; a snapshot overwrite can lose tasks |
| Chief of Staff (§07) | Supervisor verifies claims and picks the next step | No delegation across departments, deadlines, expense monitoring or briefings |
| Observability (§25) | Launcher status (APP, DATABASE, AI MODEL, WORKFLOW, LOCAL AGENT), integration registry, Observer diagnostics | Scheduled-task health (the PC lead tasks failed silently), model usage/cost, queue depth, and the "configured vs operational" distinction across all integrations |
| Memory layers (§11) | Facts (semantic), runtime events (episodic), vault (procedural/semantic), research store | No explicit layer separation, no founder-private vs employee-accessible boundary, no decision log |
| Reporting (§26) | Lead status emails, Lead Agent Notes, pulse | No daily/weekly/monthly company report built from durable records |
| Finance mode (§21) | Personal finance with truth states, credit, payouts | Company/venture P&L, expenses, AI/infra cost tracking; personal vs company separation |
| Real estate outcomes (§15) | Outcome statuses and per-closing revenue fields in `lib/lead-workflow.ts` | Feedback captured from Annie is manual and sparse; no conversion analytics |
| Security (§27) | Owner gate, email guard, approvals, no live trading paths | Owner passcode not confirmed set on the PC; per-employee identities; secret rotation; backup verification |

### 2.3 Missing
- Department structure beyond the three agents: Strategy Researcher, Quant Developer, Risk & Validation, Execution Operator (disabled), Market Researcher, QA, Finance, Research, Engineering roles.
- Strategy registry, account registry, prop-firm rule registry, portfolio risk engine, execution adapters, emergency stop (Phases H–I; correctly not started).
- Company-level financial accounting (revenue/expenses by venture).
- Formal release records (version → commit → binary → rollback) as a standing procedure (Stage 05).
- Architecture decision records.
- A Codex-readable rules file (`AGENTS.md`); Codex currently gets the rules only through a pasted prompt.

---

## 3. Conflicts with existing architecture or policy

| # | Conflict | Evidence | Proposed resolution (needs approval) |
|---|---|---|---|
| C1 | Branch policy: CLAUDE.md says push only to `claude/vibrant-turing-xl9x8l`; the directive requires isolated development; the PC now runs the development branch | `CLAUDE.md`; PC `git log` showed `development/hjv-observer-stage04` | Define 3 branches: `claude/vibrant-turing-xl9x8l` = production (PC), `development/*` = work, one per stage or feature; release = reviewed fast-forward merge. Return the PC to the production branch after merging what's running now |
| C2 | Stage 04 described as pending | `2b2fbd9`, `fc5dba1`, handover "Stage 04 implemented" | Record Stage 04 as implemented; next is Stage 05/06 |
| C3 | Vercel "historical" but used for vision, cache, workflow | `lib/jarvis-models.ts`, `lib/runtime-cache.ts`, `workflows/` | Keep (they work locally); record as dependencies; optional later replacement |
| C4 | SOP-003 step 9 requires a "deployment preview", which belongs to the Vercel era | `sop-003-build-test-qa-release.md` | Amend: replace with local production build + screen check + Windows CI build |
| C5 | Trading strategy statements already embedded in code ("discretionary from bank-level zones on NQ/MNQ and YM/MYM, 30m/2h/3h/4h"; DEVIANT "day win rate" definition) vs directive "strategy provided separately" | `lib/workforce-agents.ts` (TRADING_OBSERVER role), `docs/trading/deviant-learning-objective.md` | Founder confirms these are his own statements; then move them into a founder-approved strategy document that the prompt references. Until confirmed, treat them as CLAIMED, not VERIFIED |
| C6 | Master lead data in a Claude artifact vs company-owned data | `leadgen/PLAYBOOK.md` (Claude Sheet master) | Move the master to Supabase (with Annie's Google Sheet as her view); keep the Claude Sheet read-only during transition |
| C7 | Values statement ("God first, integrity, stewardship") not in the Constitution | Constitution §1–3 | Add as a Constitution preamble amendment if the founder wants it in controlling law |
| C8 | Directive §15 "approximately 20 leads" vs playbook "never pad" | `PLAYBOOK.md` Daily operations | No real conflict: 20 is the target, quality wins; state this explicitly |

---

## 4. Technical dependencies (what must exist before what)

1. **Environment separation (C1)** → every later release.
2. **Durable task + employee records** → Chief of Staff delegation, reporting, Floor-as-truth, performance evaluation.
3. **Observer Stage 05/06 (release record + live validation)** → Stage 07 reconciliation → Stage 08 contextual memory → System Learning (Phase E).
4. **Founder strategy document** → Phase H (indicators/EAs). Nothing in Phase H starts before it.
5. **Account + prop-firm rule registry + deterministic risk engine** → any execution (Phase I). Execution adapters come last.
6. **Lead data in Supabase (C6)** → runtime Lead Intelligence employee, outcome analytics, revenue attribution.
7. **Company finance ledger** → Finance department, venture P&L, AI-cost tracking.
8. **Observability of scheduled jobs** → safe founder absence (1–4 weeks).
9. **Always-on hosting** (decision pending) → founder absence and phone access with the PC off.

---

## 5. Operational and security risks

| Risk | Severity | Evidence | Mitigation |
|---|---|---|---|
| Production = development branch (C1) | High | PC on the development branch | Roadmap 0.1 |
| Revenue op stops when Claude usage is exhausted | High | Nov 30–Dec 1 outage; root cause confirmed by "4H limit" | Deterministic enrichment worker (§6); failure alert by 6:35 AM |
| Owner login may be off | High (if unset) | `JARVIS_OWNER_PASSCODE` unconfirmed; private network alone is not authentication | Founder confirms; set it if missing |
| Lead data and seller phone numbers in a vendor artifact | Medium | C6 | Supabase master with row-level security |
| Scheduled cloud runs bound to one Claude conversation | Medium | Triggers persist to this session; archiving the session would stop them | Fresh-session triggers with standalone prompts, or in-app scheduler |
| Prompt injection from listing text into an agent with write tools | Medium | `claude -p` reads Zillow descriptions with sheet-write tools | Deterministic extraction; LLM sees listing text only in read-only contexts |
| Disputed trading history used as learning data | Medium | Handover: 25 entries / 24 exits disputed | Stage 07 before Phase E; learning reads validated records only |
| Finance lock taken as security | Low | `lib/finance-lock.ts` is a privacy screen; data is in the client bundle | Documented; real protection is the owner passcode |
| Single PC as the only runtime | Medium | Launcher, Observer, workers on one machine | Always-on host decision; backups verified |

---

## 6. Where deterministic software beats an AI agent

| Job | Today | Recommendation |
|---|---|---|
| Zillow listing enrichment (phone, days, views, saves, history) | `claude -p` drives Agent Reach | Python worker calls `agent-reach` and parses the page; no model, no usage limit. LLM only to summarize long descriptions, optional |
| Listing-live QA | `claude -p` | Same worker; status is a parsed field |
| Lead grading signals (days, cuts, ownership length, corporate landlord, recent buy) | LLM in the cloud run | Deterministic scoring in `lib/lead-workflow.ts` (signals already listed in the playbook); LLM writes the note only |
| Comps lookup | LLM-driven Zillow calls | Deterministic query + formatting |
| Report numbers (counts, P&L, payouts, task status) | Mixed | Always computed from records; LLM only for narrative |
| Observer reading and lifecycle | Deterministic (C# + TS) | Keep; LLM vision stays a fallback |
| Risk limits, execution gating | n/a | Deterministic only (directive §12 agrees) |
| Separate LLM employees for QA, Market Research and Lead Intelligence | Proposed | One Lead Intelligence employee with deterministic workers underneath; split only when accountability requires it |

---

## 7. Documentation structure (proposed)

```
CLAUDE.md                         rules for Claude Code (adds a pointer to the directive + roadmap)
AGENTS.md                         NEW: same rules for Codex (points to CLAUDE.md, no duplication)
docs/company/
  constitution.md                 controlling law (unchanged until amendments approved)
  executive-operating-agreement.md
  sop-00N-*.md                    controlling procedures
  operating-structure.md          orientation map (gains the department map once approved)
  directives/YYYY-MM-DD-*.md      founder directives, verbatim, immutable, dated
  vision-assessment-YYYY-MM-DD.md this document (point-in-time)
  capability-registry.md          living: employees, skills, integrations, models, workers, with verified/configured/proposed state
  roadmap.md                      NEW living roadmap (replaces the long-term part of docs/NEXT.md)
  departments/<department>.md     created only when that department has a real employee
docs/decisions/ADR-NNNN-*.md      NEW architecture decision records (why, alternatives, consequences)
docs/trading/                     existing (handover, DEVIANT objective, learning pipeline)
docs/NEXT.md                      short-term queue only
```

**Precedence:** Constitution → Executive Agreement → SOPs → approved directives (as amended into the above) → roadmap → registry → NEXT. A directive never silently overrides controlling law; conflicts are listed (§3) and resolved by explicit amendment.

## 8. Incorporating the directive without overwriting policy

1. **Done in this change:** directive stored verbatim and dated; this assessment; the capability registry. No controlling document edited.
2. **Proposed amendments, one approval each:**
   - A1: Constitution preamble: values statement (C7).
   - A2: SOP-003: local release procedure, environment separation and release record (C1, C4).
   - A3: Operating structure: department map from directive §07, marked "target, staffed as needed".
   - A4: CLAUDE.md + new AGENTS.md: branch model, pointer to directive, roadmap and registry.
   - A5: Lead playbook: master data in Supabase (C6) and deterministic enrichment (§6).
3. Each approved amendment lands as its own commit referencing this assessment.

---

## 9. Consolidated roadmap with acceptance criteria

Phases follow the directive's A–K. "Status" is evidence-based.

### Phase 0: Stabilize what runs today (before anything new)
| Item | Acceptance criteria | Depends on |
|---|---|---|
| 0.1 Environment separation | PC back on the production branch; production contains exactly the reviewed commits; `development/*` never checked out on the PC; release record written | Founder approval (A2/A4) |
| 0.2 Lead pipeline reliability | Three consecutive weekday mornings with Annie's draft ready by 8:00 with zero manual steps; a failed PC step emails Dwight by 6:35 | Deterministic worker or usage plan |
| 0.3 Owner authentication confirmed | `JARVIS_OWNER_PASSCODE` set; phone access requires login over Tailscale | Founder |

### Phase A: Engineering foundation (mostly in place)
Acceptance: backups verified by restore test; CI builds Observer + web on every development push; ADR log started.

### Phase B: Observer reliability (Stages 01–04 done; 05–08 remain)
| Stage | Acceptance criteria |
|---|---|
| 05 Release record | Version → commit → binary hash → install steps → rollback, for the Stage 01–04 web build and the Observer binary |
| 06 Live read-only validation | 5 real trades: desktop and phone show the same revision and values; one restart mid-trade keeps the position ID; zero false entries/exits vs Dwight's broker statement |
| 07 Reconciliation | Each of the 25 disputed entries / 24 exits labelled VALIDATED, CORRECTED or DISPUTED against broker evidence; originals untouched |
| 08 Contextual memory | Each validated trade links frames, notes, corrections and outcome under one trade ID |

### Phase C: Company operating architecture
Acceptance: department map approved (A3); Supervisor role text and authority boundary rewritten as Chief of Staff without changing the `SUPERVISOR` ID; one measurable objective per active department.

### Phase D: Employee infrastructure
Acceptance: Supabase tables for employees and tasks (with leases, attempts, idempotency key, evidence, approval flag, outcome); existing three agents migrated without behavior change; a task survives a server restart and a browser close; dead-letter after N failures; the Floor reads only these records.

### Phase E: Trading intelligence
Acceptance: DEVIANT audit report (data coverage, chronological split, leakage checks, current metrics, limitations); learning reads validated trades only; reproducible run from a committed config.

### Phase F: Real estate revenue
Acceptance: master lead data in Supabase; outcome capture from Annie's sheet automated; weekly report of delivered → contacted → appointment → closing, with zero invented values.

### Phase G: Operational autonomy
Acceptance: daily and weekly reports generated from records; a 3-day founder-absence drill with no manual intervention and correct escalations.

### Phases H–K
Gated by the founder strategy document (H), the risk engine + paper trading + founder approval (I), Phase D completion (J), and venture readiness (K). No work until their gates are met.

---

## 10. Founder approvals required

1. Branch model and returning the PC to the production branch (C1, A2, A4).
2. Pushing these documents (docs-only) to the development branch, or another location.
3. Each amendment A1–A5.
4. Confirmation that the strategy statements in the Trading Observer prompt and DEVIANT objective are his (C5).
5. Moving the master lead data from the Claude Sheet to Supabase (C6).
6. Replacing `claude -p` enrichment with a deterministic worker (§6).
7. Always-on hosting choice and cost, if founder absence or PC-off access is wanted.
8. Any schedule change, migration application, Observer install, replay or live-trading activation (unchanged reserved actions).
