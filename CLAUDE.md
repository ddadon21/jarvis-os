# JARVIS — project rules for every Claude session

JARVIS is Dwight's personal operating system (Himie Johnson Ventures): a Next.js 15 app run on his
Windows PC (`python scripts\start_jarvis_local.py` pulls, builds and starts it), a Windows Observer
(`desktop/JarvisObserver`, C#, built by GitHub Actions), a Python lead worker (`leadgen/`), and a
nightly Claude lead run (see `.claude/skills/nightly-lead-run`). Data lives in Supabase snapshots
(`lib/jarvis-runtime.ts` readStoredJson / writeStoredJson).

## Hard rules (never break)
- **Never contact sellers, owners, or anyone but Dwight.** Ms. Annie (licensed agent) makes every call.
- **Anything for Annie is a Gmail DRAFT that Dwight sends.** Never send to Annie. (A hook enforces this:
  `.claude/hooks/email-guard.mjs` only lets Claude email Dwight and his ntfy phone address.)
- **No fake data.** Never invent balances, prices, leads, comps, ARV, scores, outcomes or revenue.
  Missing → show "—", NOT CONNECTED, NOT TRACKED, or STALE. Every number shows its source.
- **No money movement, no offers, no contracts, no live trades** without Dwight's explicit approval.
- Push only to branch `claude/vibrant-turing-xl9x8l`. Never force-push. No PRs unless asked.
- Don't put model names in commits or code. Don't commit secrets (`.env.local` stays local).
- Internal IDs stay stable (e.g. agent `DEAL_FINDER` is displayed as "Lead Generator").

## Design standard (all modes)
- One environment: black room, low deep-red glow, the JARVIS orb behind the content. Modes (Trading, Life,
  Finances, Real Estate) live in `app/ambient/page.tsx` (`/home?mode=…`); the "● JARVIS" dropdown switches.
- Full-screen vertical scenes via `app/scene-deck.tsx` (wheel, swipe, arrows, dot indicator). No tab bars,
  no card grids, no permanent side panels. Lines and spacing, one strong number per scene.
- Persistent: current-state strip (top right, sideways-scroll on phone), Control Center + fullscreen
  (bottom left), Mini Workforce (bottom right → the Floor), "● JARVIS" command.
- iPhone first-class: no horizontal overflow, stack vertically, details open as bottom sheets.
- Shared primitives: `app/life-mode.module.css` (s), `app/finance-mode.module.css` (f).

## Domain logic lives in `lib/`, not in components
- Finance: `lib/finance-model.ts` (truth states, plan), `lib/finance-import.ts` (current data), `lib/finance-credit.ts`.
- Leads: `lib/lead-workflow.ts` (vetted checklist, statuses, outcomes), `lib/annie-delivery.ts`, `lib/annie-sheet.ts`.
- "Vetted" = contact info (DNC-checked phone or mailing address) + owner + property notes + property facts.

## Observer engineering requirements

For the current Observer development baseline and next task, read the [engineering handover](docs/trading/observer-handover.md).

- Keep position state, order state and observation health independent. A missing, stale or conflicting observation changes health. Retain the last confirmed position and its identity until credible evidence confirms a position change or exit. Associate protective orders with that position and track them independently.
- Preserve raw observations and artifacts, identify disputed evidence, and keep validated trades and explicitly labeled trader corrections traceable to that evidence. A durable receipt confirms storage only. Future learning may use validated trade records and explicitly labeled corrections only.
- Use validated instrument specifications, quantities and prices in financial calculations. Preserve initial risk separately from current stop protection. Display financial values according to their own evidence age.
- Turn every confirmed live defect into a permanent regression test in its repair stage. Stage 02 covers conflicting fractional size and financial propagation, protective order changes and multiple targets, and a stop moved into profit. Stage 03 covers continuous identity through ambiguous reads, partial exits, overnight sessions and restarts, plus stale price/P&L and desktop/mobile state parity. Use recorded evidence or synthetic replay, without interacting with live orders.
- Develop against the latest local baseline. The older Vercel deployment is outside the active Observer architecture. Preserve historical outboxes and require founder approval and independent trade reconciliation before any recovery replay.

## Before you finish
`npm run typecheck && npm test && npm run build` (or `/ship`). For UI changes run the
`jarvis-screen-check` skill (desktop + iPhone screenshots, zero overflow).
