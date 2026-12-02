# Release record: web release 2 (candidate): Stage 04 independent-review fixes

**Status:** APPROVED by the founder 2026-12-02 at release commit `1e3d61a` (Codex re-review of `1e3d61a` not performed before approval; the founder accepted that). Release 1 verified on GitHub: production `9cc9d64`, tag `release/web-2026.12.02-1`. **RELEASED** 2026-12-02: production branch at `1e3d61a` and tag `release/web-2026.12.02-2` verified on GitHub; founder verified on the PC: passcode lock, relock on hide, calendar only with JARVIS Cloud, `authorityHealth.checkpointFailures: 0`. **Base:** production release 1 (`9cc9d64`).
**Proposed tag:** `release/web-2026.12.02-2`. **Branch:** `repair/stage04-review-fixes`.
**Commits:** `bef8856` (first fixes), `f010411` (re-review fixes), then a merge of `docs/hjv-master-vision`, so the release carries the approved SOP-003 v1.1 and these records. The release commit is the branch head named in the approval.
**Creator:** engineering session (Claude). **Reviewer:** Codex (independent). **Approver:** founder.

## Codex review 1 (of `9cc9d64`): "approve with fixes"
| # | Finding | Sev. | Outcome |
|---|---|---|---|
| 1 | Failed checkpoint write still publishes a revision | High | `bef8856` partial (counted only); **`f010411` fixed**: a reading whose checkpoint cannot be saved (one retry) is not published, reported `rejected: NOT_DURABLE`; the Observer's next frame repeats the change |
| 2 | Startup checkpoint race | High | Fixed `bef8856` (Codex confirmed) |
| 3 | SOP-003 preview gate fails (Vercel) | High | See re-review #2 |
| 4 | observe-frame reports rejected frames as accepted | Med | Fixed `bef8856` (Codex confirmed); behavioral route test added `f010411` |
| 5 | Finances unlock completes after page hidden | Med | Fixed `bef8856` (Codex confirmed); rule moved to `lib/finance-lock-flow.ts` and sequence-tested `f010411` |
| 6 | Any cloud sign-in reveals cached calendar | Med | `bef8856` partial; **`f010411` fixed** (re-review #3) |
| 7 | Empty week shows $0.00 | Low | Fixed `bef8856` (Codex confirmed) |

## Codex re-review (of `bef8856`): "approve with fixes"
| # | Finding | Outcome in `f010411` / merge |
|---|---|---|
| 1 | Checkpoint durability; new epoch only on next commit | **Fixed.** No publish without a saved checkpoint. The restarted server serves the recovered state under its own epoch from its first read (same revision, newer commit time), so open screens move off an unsaved revision immediately. Tests: "a reading whose checkpoint cannot be saved is not published…", "restart: the recovered state is served under the new epoch at once…", plus the restart/identity test |
| 2 | SOP-003 preview gate still fails | **Resolved by process, not code.** The code commit carried SOP-003 v1.0 because the founder-approved v1.1 (amendment A2: no deployment-preview gate; local production) lived only on the docs branch. The release branch now merges the docs branch, so the release itself carries v1.1. The failing GitHub status is the old Vercel integration reporting "Account is blocked"; it builds nothing that runs. Founder option: disconnect the Vercel GitHub app (GitHub → Settings → Applications) to remove the red check |
| 3 | Calendar access survives a direct account switch / denial | **Fixed.** Access is recorded per user (`lib/trading-cloud-access.ts`); a new user, a switch or a denial starts with no access; the calendar, cloud sync and cloud image reads all use the same rule, so user A's journal is never shown to or pushed to user B's workspace |
| 4 | Regression tests matched source text | **Fixed.** Behavioral tests: rejected readings driven through the screen-fused, local-OCR and desktop-closure route paths (STALE and NOT_DURABLE); Finances unlock as an event sequence; calendar access through sign-in, switch, denial. One source assertion remains only to prove every gate uses the tested rule |

## Evidence (development session, 2026-12-02, `f010411`)
- Node tests 179/179; TypeScript clean; production build OK.
- Screen check, all 5 modes at desktop and iPhone: overflow 0, no page errors.
- Real browser (Playwright) against the production build: set passcode → open; page hidden → LOCKED; passcode check slowed to 1.5 s with the page hidden and shown again mid-check → stays LOCKED; normal unlock → open; 0 page errors.
- No C# changes (the Observer binary is unchanged). No migrations.

## Behavior notes for the founder
- Each JARVIS restart starts a new epoch (visible in `/api/trading/state → authority`); the revision keeps counting.
- If the checkpoint folder is unwritable, readings are held back (`authorityHealth.rejected.NOT_DURABLE`, `checkpointFailures`) and the trading values go STALE instead of showing something a restart would lose.

## Steps (after approval)
1. On the PC (production branch checked out, release 1 done): `git fetch origin`, `git merge --ff-only origin/repair/stage04-review-fixes`, `git push origin claude/vibrant-turing-xl9x8l`, `git tag release/web-2026.12.02-2`, `git push origin release/web-2026.12.02-2`.
2. Start JARVIS with the launcher; it rebuilds.
3. Verify: `/api/trading/state` shows `authority` and `authorityHealth.checkpointFailures: 0`; Finances asks for the passcode; THIS WEEK shows "—" when empty; calendar shows only after JARVIS Cloud sign-in.

## Rollback
`git checkout release/web-2026.12.02-1`, then start the launcher with `--rebuild`.
