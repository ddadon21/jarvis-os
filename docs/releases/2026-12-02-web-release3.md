# Release record: web release 3 (candidate): Observer live defects D1–D4 (server side)

**Status:** CANDIDATE, needs independent review (Codex) and founder approval.
**Base:** production release 2 (`1e3d61a`). **Branch:** `repair/observer-live-defects`. **Commit:** `177ee94`.
**Proposed tag:** `release/web-2026.12.03-1`. **Creator:** engineering session (Claude). **Reviewer:** pending. **Approver:** founder.

## Evidence
Founder's `/api/trading/state`, 2026-12-02 (authority revision 533, Observer 1.1.21). The observer read **GC**, LONG 4, STOP entry 3649.5, stop 3637, chart risk chip **$524**. The GC point value gives 12.5 × $100 × 4 = $5,000; the chip implies $10.48/pt, which is Micro Gold (MGC, $10/pt + fees). Diagnostics: `wrongSymbolRate` 0.7736.

## Changes
| Defect | Change | Regression test (`tests/observer-live-defects.test.mjs`) |
|---|---|---|
| D2 chart risk ignored | Before a fill, the chart chip wins over the estimate (`lib/trading-risk-evidence.ts`); `plannedRiskSource` is CHART; agreement within ×1.25 (fees, rounding) is not a mismatch; no chip → estimate; neither → "—" | recorded draft → $524 CHART, no false alert at a $1,000 target |
| D1 symbol misread (consequence) | Mismatch flagged; when the chip's implied point value fits the micro/mini sibling, the screen shows SYMBOL CHECK (e.g. "chart risk fits MGC, not GC"). Dollars no longer use the misread symbol before a fill | recorded draft → `likelySymbol: MGC`, implied $10.48/pt |
| D3 alerts on a draft ticket | RISK LIMIT needs a working order, or a draft (symbol/side/size/entry/stop) unchanged for 10 s. One alert per stable draft, not per edit. Message says chart or estimated | edits with side flipping → no alert; held 11 s → one alert; working order → immediate |
| D4 stale PREPARING shown as current | A PREPARING reading older than 45 s shows WAITING; a working order stays PENDING (its freshness is shown separately) | 2.5 h-old draft → WAITING |

The new runtime tests fail on production `1e3d61a` (4 of 6; the other 2 test the new module) and pass on `177ee94`.

## Not in this release (needs the PC)
- **D1 root cause** is in the C# reader (header/title symbol choice). Finding it needs the saved OCR snapshots on the PC (`%LOCALAPPDATA%\JarvisObserver`), and the fix is an Observer build and install (separate approval).
- **D5 cloud vision unavailable:** check the AI provider keys in `.env.local` on the PC.
- The chip value carries over between reads (`riskUsd` falls back to the previous read). A stale chip after the ticket changes is possible; the 10 s draft rule limits alerts on it. Tracked for the Observer stage.

## Verification (development session, 2026-12-02)
- Node 185/185; TypeScript; production build.
- Screen check, 5 modes at desktop and iPhone: overflow 0, no page errors.
- Real browser against the production build with the recorded reading posted to the local ingest (test secret, temporary checkpoint folder): readout shows `RISK · CHART -$524.00` and `SYMBOL CHECK · chart risk fits MGC, not GC · estimate $5,000` on desktop and phone (one line on phone, no overlap).

## Steps (after approval)
On the PC: `git fetch origin`, `git merge --ff-only origin/repair/observer-live-defects`, `git push origin claude/vibrant-turing-xl9x8l`, `git tag release/web-2026.12.03-1`, `git push origin release/web-2026.12.03-1`, then start the launcher. Verify: while preparing an order, the readout's risk shows `RISK · CHART` with the chart's number, and no RISK LIMIT appears while the ticket is still being edited.

## Rollback
`git checkout release/web-2026.12.02-2`, then the launcher with `--rebuild`.
