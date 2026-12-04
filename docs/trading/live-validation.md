# Observer live validation (founder plan 1.4)

**Goal:** prove, during the founder's normal trading, that what JARVIS shows matches what actually happened. No extra trades are placed for testing. Read-only: the Observer never places, changes or cancels orders.

**Build under test:** Observer **1.2.0** (Stage 01–03 reader; CI artifact `JarvisObserver-win-x64`, `BUILD-INFO.txt` holds the SHA-256 and source commit) with web release 3 (`release/web-2026.12.03-1`). The tray / Floor shows the version; the check is void if it says 1.1.21.

**December 4 continuation:** that pair is the originally proposed baseline. Use the exact separately approved pair in the release record if it supersedes the original plan. Before Day 1, record the running executable path, runtime version, SHA-256, web release tag and commit, and the Windows checkout plus running-build evidence. Confirm authenticated iPhone access and that journal sync settings match the approved baseline. Complete at least five ordinary trading days and five actual trades; extend the period when representative cases or restart continuity remain open.

**Period:** 5 trading days (minimum), longer if a critical defect is found.

## Each trading day (founder, about 2 minutes after the session)
1. Open JARVIS → Trading. Compare each trade JARVIS recorded with the platform's own trade history:
   symbol (MGC vs GC!), side, size, entry, exit, P&L.
2. Tell Claude in one line, e.g. "Day 2: 3 trades, all match" or "Day 2: JARVIS showed GC, it was MGC" (a screenshot helps).
3. Note anything odd you saw live: wrong phase (preparing / working / in trade), a false or missing risk warning, stale numbers that did not recover, phone and PC disagreeing.

## Conditions to cover during the period (as they happen naturally)
| Condition | Seen? | Result |
|---|---|---|
| Order prepared, then cancelled | | |
| Working order, then filled | | |
| Stop or target modified while in a trade | | |
| Partial exit | | |
| Normal full exit | | |
| TradingView / Observer restarted mid-session | | |
| PC sleep or network drop, then reconnect | | |
| Phone and PC open at the same time | | |
| Micro and full-size contract of the same market | | |

## Defect log
| Date | What JARVIS showed | What actually happened | Severity | Fix / test |
|---|---|---|---|---|

**Severity:** CRITICAL = wrong symbol/side/size, a trade missed or invented, wrong P&L beyond fees, a real risk warning missing. MAJOR = wrong phase or stale value that does not recover. MINOR = display or wording.

**Pass:** the period ends with no open CRITICAL or MAJOR defect, and every defect found has a permanent regression test.
