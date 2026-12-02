# Release record: web release 3 (candidate): Observer live defects D1–D4 (server side)

**Status:** CANDIDATE at `c2240e4`, needs founder approval. **Independent review: WAIVED by the founder (chat, 2026-12-02)** after three Codex rounds, with the design simplified so the reviewed failure class cannot occur.
**Base:** production release 2 (`1e3d61a`). **Branch:** `repair/observer-live-defects`. **Commits:** `177ee94` (first fix), `97d3531` (review fixes), `4a21106` (re-review fixes), `1060b4a` (single-reading rule), `cb759c7` (calculation-only risk; release candidate).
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

## Independent review (Codex) of `177ee94`: REJECT. Fixed in `97d3531`
| # | Finding | Sev. | Fix |
|---|---|---|---|
| 1 | A prior ticket's chip could price the current ticket (carried in the frame merge and the runtime): a GC working order showed the MGC $524, suggested SYMBOL CHECK and skipped a real warning | High | Chip bound to the ticket it was read on (`riskUsdKey`) and its reading time (`riskUsdAt`); counts only for the same ticket within 45 s; the merge no longer carries it across a resize/stop edit. Tests: cross-ticket GC order, merge resize/stop edit, 60 s-old chip |
| 2 | `UNKNOWN + ORDER_WORKING` showed PENDING_ORDER but skipped RISK LIMIT | High | One working-order rule for phase and alerts. Test: UNKNOWN + ORDER_WORKING alerts |
| 3 | Re-sent readings (inconclusive uploads) completed the 10 s draft timer | Medium | Timer runs on the observer's reading time; needs 2+ readings spanning 10 s; restarts after a 15 s gap. Test: re-sent reading at 4-14 s does not alert; fresh confirm does; 30 s gap restarts |
| 4 | Stale planned risk and symbol suggestion shown while WAITING | Medium | Cockpit strip and the Floor show "—" and no suggestion when the reading is stale |
| — | `npm test` needs `--experimental-strip-types` on Node 22.17 | Note | Added to the test script |

The 5 new tests fail on `177ee94` and pass on `97d3531`. Node 190/190, TypeScript, build, screen check 5 modes desktop+iPhone (overflow 0, no errors), real browser: GC order after MGC ticket shows `RISK EST. -$5,000`, RISK LIMIT, no symbol check.

## Codex re-review of `97d3531`: REJECT. Fixed in `4a21106`
| # | Finding | Sev. | Fix and test |
|---|---|---|---|
| 1 | Frame merge carried the chip without its read time; the route forwarded it and the runtime restamped it, so an expired $524 chip kept suppressing a $5,000 warning | High | Merge carries the chip only with its original `riskUsdAt`/`riskUsdKey` (none = not carried); the route forwards them; the runtime keeps them. Tests: merge keeps read time; route forwards it; 48 s replay warns |
| 2 | A chip survived FLAT and priced a new ticket with identical terms | High | Chip cleared when the ticket ends (FLAT or no order); never bound on an open position. Test: $400 chip, FLAT, same-terms order warns on the $500 estimate |
| 3 | A stale draft raised a new RISK LIMIT when its chip expired; the cockpit showed it while WAITING | Medium | RISK/TRADE LIMIT need a ticket reading under 15 s old; the cockpit never shows a warning in WAITING. Test: re-sent stale draft at 60 s, no warning; browser: stale draft hides the warning, fresh working order shows it |

Node 194/194; the new tests fail on `97d3531`. TypeScript, build OK.

## Codex third review of `4a21106`: REJECT. Replaced by one rule in `1060b4a`
Rather than patch carry-and-expire again, the chip rule is now: **the chart chip is evidence only for the screen reading it appears in** (same reading time, same ticket terms). Nothing carries between readings. With **one 45 s freshness window** for chip, warning, cockpit and Floor.
| # | Finding | Sev. | Outcome |
|---|---|---|---|
| 1 | Chip reused after the ticket changed (4 → 8 → 4 contracts) and skipped a $500 warning at $450 | High | Impossible under the single-reading rule. Test: 4 → 8 → 4 uses the $500 estimate and warns |
| 2 | FLAT + PREPARING dropped a fresh chip and warned falsely on the $5,000 estimate | High | A ticket ends only when none is on screen (status AND intent). Test: FLAT + PREPARING keeps $524, no warning at $1,000 |
| 3 | 48 s hold: risk shown as current (45 s) but warning gated at 15 s | Medium | One 45 s window for everything. Test: chipless read at 4 s warns at once; held at 48 s still warns; at 50 s no warning and the display blanks |
| — | (found in self-review) Floor showed a stale working order's risk | — | Floor uses the same 45 s reading rule (open positions keep initial risk) |

Trade-off (deliberate): a frame where OCR misses the chip uses the estimate for that frame, so JARVIS may warn when unsure but never hides a real warning. Node 196/196; the 5 new tests fail on `4a21106`; TypeScript, build, screen check (5 modes, desktop+iPhone), browser: stale draft hides the warning, fresh working order shows it.

## Founder decision: risk is always calculated (`cb759c7`)
Planned risk = |entry - stop| x dollars per point (validated instrument table) x contracts, always. The chart's risk chip **never changes the risk or suppresses a warning**: every Codex finding (a chip hiding or faking a warning) is impossible by design. The chip is only a **symbol check**: when a chip read in the same reading is far off the calculation and fits the micro/mini sibling, the screen shows `SYMBOL CHECK · chart shows $524 risk, which fits MGC, not GC`, and the warning text says so.
Kept: warnings only for a working order or a draft held 10 s over 2+ real readings; one 45 s freshness window for warning and display; stale drafts show WAITING; chip cleared when no ticket is on screen.
**Known trade-off until the GC/MGC reader fix:** a misread symbol shows the wrong (higher) risk and a warning, with SYMBOL CHECK beside it. Safe direction: never a hidden real risk.
Evidence: Node 192/192 (tests rewritten for the calculation rule, all live scenarios kept), TypeScript, build, screen check, browser: recorded GC draft shows `RISK EST. -$5,000` and the SYMBOL CHECK line on desktop and iPhone.

## Stress test before release (`c2240e4`)
- **Instrument table** locked to CME specs by test: 12 contracts (tick size × tick value = $/point), micro/full parsing, exact risk/P&L.
- **Lifecycle stress test** through the real HTTP APIs on a production build: 10 instruments (MNQ, NQ, MES, ES, MGC, GC, MCL, CL, MYM, M2K), long and short, draft → working order → fill → price move → stop moved into profit → exit. **120/120 checks**: planned risk, open P&L, target reward, initial risk kept after the stop move, state API agreement, clean exit. The server correctly rejected future-dated and stale readings when the test itself drifted.
- **Screen**: open MGC 4 @ 3649.5 shows P&L +$240, init. risk −$500, reward +$1,040, R:R 1:2.08 on desktop and iPhone; 0 errors, 0 overflow.
- **Endpoint sweep**: every GET API answers (no 500s); missing keys reported honestly.
- **Display fixes found and made**: TODAY / Review header / Floor REALIZED show "—" with no closed trades (was $0.00); TOTAL EARNED shows "—" when unavailable (was stuck on "…"); RISK TARGET unsigned ($500.00, was +$500.00); setup messages point to `.env.local` on the PC, not Vercel.

## Not in this release (needs the PC)
- **D1 root cause** is in the C# reader (header/title symbol choice). Finding it needs the saved OCR snapshots on the PC (`%LOCALAPPDATA%\JarvisObserver`), and the fix is an Observer build and install (separate approval).
- **D5 cloud vision unavailable:** check the AI provider keys in `.env.local` on the PC.
- The chip value carries over between reads (`riskUsd` falls back to the previous read). A stale chip after the ticket changes is possible; the 10 s draft rule limits alerts on it. Tracked for the Observer stage.

## Verification (development session, 2026-12-02)
- Node 185/185; TypeScript; production build.
- Screen check, 5 modes at desktop and iPhone: overflow 0, no page errors.
- Real browser against the production build with the recorded reading posted to the local ingest (test secret, temporary checkpoint folder): readout shows `RISK · CHART -$524.00` and `SYMBOL CHECK · chart risk fits MGC, not GC · estimate $5,000` on desktop and phone (one line on phone, no overlap).

## Steps (after approval)
On the PC: `git fetch origin`, `git merge --ff-only origin/repair/observer-live-defects` (head `c2240e4`), `git push origin claude/vibrant-turing-xl9x8l`, `git tag release/web-2026.12.03-1`, `git push origin release/web-2026.12.03-1`, then start the launcher. Verify: while preparing an order, the readout's risk shows `RISK · CHART` with the chart's number, and no RISK LIMIT appears while the ticket is still being edited.

## Rollback
`git checkout release/web-2026.12.02-2`, then the launcher with `--rebuild`.
