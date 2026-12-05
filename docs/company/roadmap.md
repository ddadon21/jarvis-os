# HJV roadmap (living to-do list)

**Source of truth for what we are building:** [`directives/2026-12-03-master-execution-plan.md`](directives/2026-12-03-master-execution-plan.md) (founder, verbatim). Long-term destination: `directives/2026-12-02-master-directive.md`.
**This file holds the status of every item.** Founder instruction (2026-12-03): the master plan is the to-do list; items we already had go at the end.
**Rule:** approved operations keep running throughout. Live migrations, Observer installs, production releases, spending and anything touching live money or trading need the founder's approval.
**Focus (founder, 2026-12-03):** make money that lasts. Prefer work that produces or protects revenue: accurate trading information, and leads that reach a closing.

Status words: **Done** (verified, with evidence) · **Running** (in daily use) · **Implemented** (built and tested, not yet validated live) · **Partial** · **Designed** · **Planned** · **Not started** · **Waiting on founder**.

## Phase 1 — Finish the Observer (current)
| # | Item | Status (2026-12-03) | Evidence / next step |
|---|---|---|---|
| 1.1 | Release 3: instrument identification and risk warnings | **Implemented** (`c2240e4`), stress-tested, waiting for the founder to install | Risk always calculated (entry–stop × point value × contracts); chart chip only raises SYMBOL CHECK; no warnings while a ticket is being edited; stale drafts show WAITING. Point-value table locked to CME specs by test (12 contracts); lifecycle stress test 120/120; "uncertain instrument → unverified" not built yet. Record: `docs/releases/2026-12-02-web-release3.md` |
| 1.2 | Remaining observation and financial accuracy | **In development** | The December 4 candidate prioritizes selected order/position evidence over chart context and marks unresolved ticket risk unverified. Regression coverage includes GC/MGC, NQ/MNQ, and unrelated protective orders. The original Windows OCR capture and cloud vision status are still needed. |
| 1.3 | Desktop/mobile synchronization | **Implemented** (releases 1–2 installed) | Server authority, revisions, shared feed. Live validation pending (1.4) |
| 1.4 | Live read-only validation | **Blocked on Windows evidence and rollout**. Plan `../trading/live-validation.md`. | Confirm the current PC pair, qualify and approve the new exact pair, then observe at least five ordinary trading days and five actual trades. |
| 1.5 | Reconcile historical trading data | **Not started** | Backup preserved (12,644 files); Stage 01 migration not applied; disputed records stay disputed |
| 1.6 | Contextual evidence capture | **Partial** | Observer saves OCR snapshots/screenshots locally; no lifecycle linkage or annotation UI yet |
| 1.7 | Observer release documentation | **Tested** | [Observer 1.2.1 and web candidate](../releases/2026-12-04-observer-1.2.1.md) records the paired source, Windows and web CI, hashes and rollback. Independent review, founder approval and live validation are pending. |

## Phase 2 — Trading system learning
| # | Item | Status |
|---|---|---|
| 2.1 | Persistent trading memory | **Planned** (journal tables exist; no linked memory) |
| 2.2 | Connect observations, screenshots, notes, corrections | **Planned** |
| 2.3 | Audit and develop DEVIANT | **Partial**. Source inspection found that the training label reader admitted raw durable trades. The isolated candidate reads closed, independently reviewed snapshots, retains correction provenance, and excludes current disputes. Research datasets, existing model artifacts, and profitability remain unverified. |
| 2.4 | Python quant research infrastructure | **Not started** |
| 2.5 | Formalize the founder's trading strategy | **Waiting on founder** (strategy text in the repo stays unverified) |
| 2.6 | Pattern recognition | **Not started** (needs 2.1, 2.4) |
| 2.7 | Independent strategy research | **Not started** |
| 2.8 | Continuous learning and evaluation loops | **Not started** |

## Phase 3 — Employee operating infrastructure
| # | Item | Status |
|---|---|---|
| 3.1 | Permanent employee identities | **Partial** (Observer, Supervisor, Lead Generator `DEAL_FINDER` exist; design in `engineering/employee-os.md`) |
| 3.2 | Department and employee registries | **Tested in isolation**. The migration seeds the three existing identities with their current permission ceilings in the primary workspace. Runtime adoption and migration approval are pending. |
| 3.3 | Persistent task queues | **Partial, tested in isolation**. Workspace-scoped task records, idempotency, claim and renewal, fenced completion, and bounded retry survived the isolated database checks. The current loop still uses snapshots. Cutover, remote worker credentials, approval and verification routing remain open. |
| 3.4 | Employee permissions | **Partial** (email guard hook, owner passcode; no per-employee enforcement) |
| 3.5 | Connect MCPs and APIs | **Partial** (capability registry: `capability-registry.md`) |
| 3.6 | Company-owned skills | **Partial** (`nightly-lead-run`, `fsbo-enrich`, `jarvis-screen-check`, `/ship`, `/finance-update`) |
| 3.7 | Model routing and fallback | **Planned** |
| 3.8 | Scheduling and independent workers | **Partial** (cloud scheduled runs still depend on a Claude session) |
| 3.9 | Error recovery and monitoring | **Partial, tested in isolation**. The full and miniature floors and `/workforce` share the same model-worker feed. Stale or unsupported `RUNNING` states are unverified. Active task and heartbeat are visible. A requested pause distinguishes the attempt still running. Visiting `/workforce` no longer restarts schedules from cached browser settings. Verified with Node regressions, the viewport matrix, and synthetic desktop and iPhone profiles. Cross-worker leases, retry, recovery and cost tracking remain separate work. |
| 3.10 | Employee performance and cost tracking | **Not started** |

## Phase 4 — Real estate revenue operations
| # | Item | Status |
|---|---|---|
| 4.1 | Remove dependence on Claude subscription limits | **Partial**: morning delivery no longer needs the PC; it still runs as a scheduled Claude session |
| 4.2 | Migrate lead intelligence into Supabase | **Designed** (`../realestate/lead-intelligence-architecture.md`) |
| 4.3 | Independent Python workers | **Designed**; shadow mode before cutover |
| 4.4 | Lead discovery and qualification | **Partial**: FSBO for-sale only, comps on every lead, dead leads replaced, wider county ring (founder rules 12/2) |
| 4.5 | Automated QA | **Partial**: cloud listing check before delivery |
| 4.6 | Reliable daily delivery | **Running**: list to the founder by 6:45 weekdays; vetted leads to Annie's sheet + Gmail draft the founder sends (from 12/3) |
| 4.7 | Track conversions and closings | **Partial**: Annie's sheet has call columns; paused while delivery to Annie is paused |
| 4.8 | Revenue attribution | **Not started** (no fee agreement recorded) |
| 4.9 | Continuous lead-quality improvement | **Not started** |

## Phase 5 — Chief of Staff and company operations
5.1 Supervisor → Chief of Staff **Partial** (Supervisor exists) · 5.2–5.8 **Planned**.

## Phase 6 — Institutional intelligence
6.1–6.8 **Planned** (company docs, directives, registry and Lead Agent Notes exist as the starting point).

## Phase 7 — Indicators, EAs and quantitative trading
7.1–7.10 **Not started**; gated on 2.5 (approved strategy) and Phase 2 research. No live execution without founder approval.

## Phase 8 — Always-on infrastructure
| # | Item | Status |
|---|---|---|
| 8.1 | Separate development and production | **In development**. `development/hjv-release-observer` includes the launcher release-tag preflight, removal of both automatic pulls, and exact-commit CI triggers. Founder approval and the Windows rollout remain pending. [Release preflight and rollback](engineering/release-architecture.md#4-local-release-selection-needs-release-approval) |
| 8.2 | Independent runtime | **Not started** (always-on host: research only, founder decision) |
| 8.3 | Operations while the PC is off | **Partial**: lead delivery runs in the cloud |
| 8.4 | Secure local-to-cloud communication | **Partial**: Tailscale |
| 8.5 | Automated backups | **Not started** |
| 8.6 | Disaster recovery | **Not started** |
| 8.7 | Infrastructure security | **Partial**: owner passcode, Finances lock, email guard |
| 8.8 | Founder-absence validation | **Not started** |

## Phase 9 — Expand the workforce
9.1–9.18 **Planned**. Existing roles: Trading Observer (9.2, read-only), Supervisor (→ 9.1), Lead Generator (→ 9.7). Execution Operator (9.6) stays disabled.

## Phase 10 — Complete every JARVIS page
10.1 Home, 10.2 Trading, 10.4 Finance, 10.5 Life, 10.6 Real Estate: **Partial** (built, partly connected to real data). 10.3 Work: **Partial**. 10.7 desktop/mobile: **Partial** (screen check, overflow 0 on every release). 10.8 unified intelligence: **Planned**.

## Phase 11 — Advanced workforce environment
11.1–11.10 **Partial / Planned**. The [workforce environment audit](engineering/employee-os.md#workforce-environment-baseline-december-45) identifies the current SVG/CSS floor, workstation fallback and missing 3D assets and camera. Visual blockout depends on stable workstation mappings and rendering baselines.

## Phase 12 — Scale the trading operation
12.1–12.9 **Not started** (after Phase 7 validation).

## Phase 13 — HJV expansion
13.1–13.9 **Not started**.

---

## Items we already had (carried over)
| Item | Status |
|---|---|
| Secure the company documents | **Done** (this branch) |
| Documentation amendments A1–A5 | **Done**: shipped in release 2 |
| Development/production transition | **Done**: releases 1 and 2 tagged and installed |
| Verify Observer release status | **Done** (by evidence) |
| Owner authentication | **Done** (founder verified the passcode prompt) |
| GC/MGC reader root cause (D1) | Selection defects reproduced with synthetic OCR rows and repaired in development. The original Windows OCR capture is still needed to attribute the live failure. |
| Cloud vision unavailable on the PC (D5) | Open: check AI keys in `.env.local` |
| Launcher and lead-task release isolation | Implemented in development under 8.1. No PC activation. |
| Web and Windows CI on the supported engineering branches | Verified on the [same candidate commit](../releases/2026-12-04-observer-1.2.1.md). |
| Verify pulse and learning crons on the PC | Open |
| Phone numbers for leads without the PC | Deferred by founder (needs a paid authorized source) |
| Using JARVIS with the laptop closed | Dropped by founder (12/2) |
| Annie delivery | **Back on** (12/3): Gmail draft Dwight sends; vetted leads only |
| Twilio reminder | Dec 15 |

**Open founder decisions:** always-on host and budget; Google Sheets write scope for Annie's sheet; when to resume Annie delivery; lead-worker cutover date after shadow mode; the trading strategy (2.5).
