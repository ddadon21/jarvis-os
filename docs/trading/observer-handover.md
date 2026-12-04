# Observer engineering handover

## Checkout and operating boundary

- Branch `claude/vibrant-turing-xl9x8l`, baseline `9a68e80685a948628e12a596f2df76e57da75494` (November 30). Stages 01–03 are working-tree changes. Review `git status --short` before editing. Preserve the pre-existing `package-lock.json` diff (+6/−126) and untracked Stage 01 migration, integration tests, and Stage 03 `lib/trading-checkpoint.ts`.
- Develop against local JARVIS on Windows. The running Observer is runtime 1.1.21, embedded commit `42ec283e`, with Windows metadata 1.1.8. The September Vercel deployment is outside the active architecture.
- Live rollout requires explicit founder approval. Preserve the running services, database, existing outboxes, and all local edits. No push, deployment, restart, migration, install, or historical replay during handover.

## Work completed in isolation

| Stage | Result |
|---|---|
| **01 · Journal integrity** | Reproduced PostgreSQL `42P10` from a partial index. Added a compatible unique index migration with legacy NULL support, explicit protocol-2 receipts, and a privileged review boundary for validated trades and corrections. Sync defaults off and uses activation cutoffs. The migration has never been applied live. |
| **02 · Observation and financial integrity** | Rejects fractional or implausible futures size, separates protective order size from position size, validates ticks, preserves quote/P&L source and age, and uses signed stop outcomes. The MNQ reference fixture passed. The last open P&L remains raw evidence after exit. |
| **03 · Lifecycle** | Desktop and local server checkpoints preserve trade identity and original open time. Relevant explicit empty-panel evidence can close the same ID despite separate order controls. Chart disappearance affects health. Protective orders retain local observation IDs and can become unobserved. Closure and journal effects are retry-safe. |

Latest completed verification: **291 C#**, **151 Node**, and **5 isolated PostgreSQL** checks passed. TypeScript, isolated Next.js production build, and Windows Observer Release build passed. The existing C# `CS1998` warning remains. Stage 02 desktop and iPhone browser checks passed using synthetic state. Live TradingView accuracy and actual phone parity remain unverified. See the [Observer README](../../desktop/JarvisObserver/README.md) and existing test harnesses.

## Evidence and open issues

- Private backup: `%LOCALAPPDATA%\JarvisObserver-Stage01-backup-20261201-021356Z`. The SHA-256 manifest verifies 12,644 files with zero second-pass mismatches. Preserve original journals, screenshots, frames, logs, and outboxes. The 25 Observer-generated entries and 24 exits are disputed evidence, pending independent broker reconciliation.
- The archive contains the `299.05` token and its journal propagation. The originating parser branch and the founder-reported missed genuine exit remain unverified. Screen observations alone cannot establish execution method, broker order ID, actual fill, or realized P&L. Verify the intended account marker for multi-account use.

## Release status by evidence (2026-12-02)

| Component | Implemented | Committed | Independently reviewed | Tested | Installed on PC | Running | Live validated |
|---|---|---|---|---|---|---|---|
| Stages 01–03 web/server (`lib/`, routes) | Yes | `ced0294` | **No** (Codex built; no cross-model review recorded) | Yes: 151 Node + 5 PGlite (Codex), re-run 2026-12-02 by Claude | Pulled to the PC with the development branch (PC HEAD seen at `6465c2f`, then pulled `9cc9d64`) | **Unverified** (see check below) | No |
| Stages 01–03 Observer (C#) | Yes | `ced0294` | No | 291 C# tests; Windows Release build in CI run [46784926911](https://github.com/ddadon21/jarvis-os/actions/runs/46784926911) (at `2b2fbd9`) | **No**: PC runs Observer 1.1.21 built from `42ec283` (CI run [46359408853](https://github.com/ddadon21/jarvis-os/actions/runs/46359408853)) | Old build running | No |
| Stage 01 database migration | Yes | `ced0294` | No | 5 PGlite checks | **Not applied** | n/a | n/a |
| Stage 04 web/server | Yes | `2b2fbd9`, review fixes `fc5dba1` | **Partial**: separate Claude code-review pass (7 findings, all fixed); no Codex/GPT review yet, so SOP-003 creator ≠ approver is not yet met | 171 Node, 5 PGlite, desktop+iPhone parity 8/8, screen check 5 modes | Pulled to the PC (as above) | **Unverified**: the launcher reported "already running, not starting a second copy", so the running server may predate the pull | No |
| Calendar privacy, THIS WEEK, Finances lock | Yes | `6465c2f` | No | Unit + browser tests | Pulled | Unverified | No |

**Check to confirm what is running:**
1. On the PC, open `http://localhost:3000/api/trading/state`. If the response contains `"authority"`, the Stage 04 server is running.
2. Open Finances. If it asks for a passcode, `6465c2f` or later is running.

**Live evidence 2026-12-02 (founder's `/api/trading/state`, GC/MGC order preparation, Observer 1.1.21):** Stage 04 server confirmed running (`authority` revision 533). Defects found, to become permanent regression tests in the next repair stage:
- **Repair status (2026-12-02):** D2–D4 and the financial consequence of D1 fixed server-side in candidate release 3 (`repair/observer-live-defects` `177ee94`, record `docs/releases/2026-12-02-web-release3.md`); D1 root cause (C# reader) and D5 need the PC. D6 fixed in release 2.
- **D1 Symbol misread (GC vs MGC).** Diagnostics: `wrongSymbolRate` 0.77 over 53 title-comparable reads; reads split between GC and MGC. A micro contract read as the full contract multiplies dollar risk by 10.
- **D2 Chart risk ignored.** The chart chip read `riskUsd` 524 (≈ 12.5 pts × $10 × 4 MGC), but guardrails used the estimate of $5,000 (GC $100/pt) and raised a false RISK LIMIT. When the chart chip and the estimate disagree, the chart value (or "unknown") must win and the mismatch must be flagged.
- **D3 Alerts on a draft ticket.** Six RISK LIMIT warnings in two minutes ($1,640–$10,160, LONG/SHORT flipping) while the order was only being prepared. Alerts should wait for a working order or a stable draft.
- **D4 Stale phase displayed as current.** Phase stayed PREPARING_ORDER 2.5 h after the last reading (freshness correctly STALE). A stale draft should present as stale/waiting, not as an order being prepared now.
- **D5 Cloud vision unavailable** on the PC (fallback reader). Check the AI Gateway / provider keys in `.env.local`.
- **D6 (nit)** `/api/trading/state` exposes the internal `lastObservationFingerprint`; strip it from responses.

**Version note:** every Observer build since `42ec283` still reports 1.1.21. The next Observer release must take a new version (see `docs/company/engineering/release-architecture.md` §7).

**Next:** Stage 05 release record (template in release-architecture §6), cross-model review of `ced0294..9cc9d64`, then Stage 06 read-only validation on real trades.

## Stage 04 · Authoritative desktop/mobile synchronization (implemented on `development/hjv-observer-stage04`; on the PC via the development branch; not formally released)

| Requirement | Implementation |
|---|---|
| Server is the sole authority | `lib/trading-runtime.ts`: `restoreTradingState` can no longer replace server state; `/api/system/restore` never writes trading; the cloud bridge no longer sends trading snapshots to restore. Supabase `jarvis_state_snapshots` is a mirror only. |
| Durable, monotonic versioning | `lib/trading-authority.ts`: every commit carries `authority = { epoch, revision, committedAt }`. Revision increases by 1 per accepted observation, is checkpointed on every commit (`server-lifecycle.json`), and continues after restart. On boot the most advanced copy of memory/cache/checkpoint wins. |
| Stale, duplicate, conflicting, out-of-order | Observations older than the last accepted one (STALE), identical repeats (DUPLICATE) and readings > 2 min ahead of the server clock (FUTURE) change nothing; counters are in `/api/trading/state → authorityHealth`. Same-timestamp readings with different content (closure + follow-up read from one frame) are accepted. |
| Same state on desktop and phone | `app/use-trading-state.ts`: one shared poller; a response is applied only when its stamp is newer. Trading cockpit, Floor (`agents-floor.tsx`), domain goals and the cloud mirror all read it; none polls the endpoint directly. |
| Identity through disconnect, restart, order changes | Unchanged Stage 03 lifecycle, now covered by Stage 04 tests: stop moved into profit, Observer disconnect and server restart keep the same `positionId`, epoch and revision sequence. |
| Independent freshness | `/api/trading/state → freshness`: connection, position, price, P&L and protective orders each carry `at`, `ageMs`, `LIVE/STALE/NONE`, computed on the server clock. Clients measure ages with the server clock (`serverNow()`, offset learned only from accepted responses), so a phone with a skewed clock shows the same ages as the desktop. |

Visual design unchanged. No C# changes in Stage 04; the Observer protocol is unchanged.

### Verification (synthetic evidence only)
- Node: 163/163 (151 existing + 12 Stage 04 in `tests/trading-authority.test.mjs`). TypeScript clean. Production build passes.
- Isolated PostgreSQL (PGlite): 5/5. Observer core (C#): 291/291 on Linux; Windows Release build via the `development/hjv-observer-stage04` workflow.
- Browser parity (desktop 1440×900 + iPhone 15 Pro Max, synthetic MNQ long): identical HUD values at the same revision; a replayed older response does not move the phone back; a stale observation is rejected; no overflow, no page errors.
- Full page crawl (10 pages × desktop + iPhone, every enabled button clicked): no page errors, no server errors, no overflow.

### Must be validated on Dwight's PC before release (not done)
1. Phone origin: the actual URL the iPhone uses (Tailscale name/IP + port) and whether `JARVIS_OWNER_PASSCODE` is set. Without it, owner login is off on that address.
2. Windows: install the Stage 04 web build only in a controlled release (the launcher pulls the checked-out branch, so this branch must not be checked out on the live PC until approved). Confirm `%LOCALAPPDATA%\JarvisObserver\server-lifecycle.json` now updates on every accepted observation and carries `authority`.
3. Read-only live check: one real trade from preparation to exit with desktop and phone open side by side; both must show the same revision (`/api/trading/state → authority`) and the same values; restart local JARVIS mid-trade and confirm the same `positionId` and a continuing revision.
4. Keep journal sync disabled and the Stage 01 migration unapplied until a separately approved rollout; reconcile disputed history before any replay.

### Known limitations
- The cloud mirror (`jarvis_state_snapshots`) can still be written by any open browser; it is never read back as authority, but it is not itself conditional on revision.
- Freshness limits are 15 s for price/P&L and 45 s for position/orders/connection (`FRESHNESS_LIMITS_MS`); the existing cockpit stale label keeps its own Stage 02 threshold.
- Disk: the checkpoint is now written on every accepted observation (atomic temp-file rename).

## Operations notes (Dec 2)
- **Supabase:** no Supabase MCP/connector is attached to the Claude cloud session. The app uses Supabase from the browser and from `.env.local` on the PC; Stage 04 does not depend on it. Live Supabase checks must be done on the PC or after a connector is authorized.
- **PC lead tasks idle since Nov 30:** the master sheet has not changed since rev 187, so neither "JARVIS FSBO enrich" (4:40) nor "JARVIS lead QA" (6:30) wrote anything. Not confirmable from the cloud. Most likely causes, in order: (1) both tasks run `claude -p`, which fails while the Claude usage limit is exhausted (Dwight hit the limit on Nov 30); (2) `JARVIS_SHEET_TOOL` not visible to the scheduled task's environment, which makes the run a silent no-op; (3) task conditions (runs only while logged on, will not start on battery). Confirm on the PC: `Get-ScheduledTask "JARVIS*" | Get-ScheduledTaskInfo` (LastRunTime, LastTaskResult) and the tail of `leadgen\enrich\nightly.log`. Schedules were not changed.

## Next priority

**Stage 04 review and controlled release.** Independent review (SOP-003, creator ≠ approver) of `development/hjv-observer-stage04`, then the PC validations above, then a separately approved release and read-only live validation. Reconcile disputed history before considering any replay. Keep sync disabled before applying the Stage 01 index in a future approved rollout.

## Preserve the rest of JARVIS

- [Architecture and setup](../../README.md), [HJV constitution and SOPs](../company/), [development notes](../NEXT.md), and [trading research boundaries](learning-pipeline.md).
- Preserve the Next.js app, Windows Observer, Supabase persistence, Python [local launcher](../../scripts/start_jarvis_local.py), Python [lead worker](../../leadgen/README.md), Supervisor and Lead Generator, and the workforce loop. The local launcher can update and restart services, so keep it outside isolated validation.
- Preserve the [lead playbook](../../leadgen/PLAYBOOK.md), Windows FSBO enrich and lead QA tasks, Claude cloud lead jobs, Agent Reach and Sheets handoff, and Annie's Gmail draft-only workflow. Leave existing pulse, learning, and workforce schedules in place.
- Reuse the existing [.claude skills](../../.claude/skills/) and [Claude hooks](../../.claude/settings.json). Preserve Claude's Google Sheets/Gmail MCP connections and the existing GitHub and Supabase tooling. Vercel tooling is historical for this local workflow.
