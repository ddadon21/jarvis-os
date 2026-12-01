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

## Next priority

**Stage 04 · Authoritative desktop/mobile synchronization.** Verify the phone's actual origin and session. Trace Observer → local JARVIS → checkpoint/state endpoint → both clients. Ensure both clients read the same authority, reject reordered state, preserve one position ID through disconnect and restart, and show each value's freshness separately from position and order state. Test locally with synthetic or preserved evidence. Follow with a separately approved controlled release and read-only live validation. Reconcile disputed history before considering any replay. Guard the endpoint and keep sync disabled before applying the Stage 01 index in a future approved rollout.

## Preserve the rest of JARVIS

- [Architecture and setup](../../README.md), [HJV constitution and SOPs](../company/), [development notes](../NEXT.md), and [trading research boundaries](learning-pipeline.md).
- Preserve the Next.js app, Windows Observer, Supabase persistence, Python [local launcher](../../scripts/start_jarvis_local.py), Python [lead worker](../../leadgen/README.md), Supervisor and Lead Generator, and the workforce loop. The local launcher can update and restart services, so keep it outside isolated validation.
- Preserve the [lead playbook](../../leadgen/PLAYBOOK.md), Windows FSBO enrich and lead QA tasks, Claude cloud lead jobs, Agent Reach and Sheets handoff, and Annie's Gmail draft-only workflow. Leave existing pulse, learning, and workforce schedules in place.
- Reuse the existing [.claude skills](../../.claude/skills/) and [Claude hooks](../../.claude/settings.json). Preserve Claude's Google Sheets/Gmail MCP connections and the existing GitHub and Supabase tooling. Vercel tooling is historical for this local workflow.
