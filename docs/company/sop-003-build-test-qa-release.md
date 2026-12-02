# SOP-003 — Build → Test → QA → Release

**Version:** 1.1 (Amendment A2, 2026-12-02; replaces the Vercel-era v1.0)  
**Owner:** Builder + QA  
**Authority:** HJV Constitution v1.1  
**Canonical engineering detail:** [`engineering/release-architecture.md`](engineering/release-architecture.md) (branches, launcher, release records, Observer releases, migrations, rollback). This SOP states the procedure; that file holds the specifics.

## Purpose
Ship small, reversible, verified changes to the local JARVIS production environment without letting the creator approve its own material work, and without development ever disrupting live operations.

## Procedure
1. Reproduce or define the problem before editing; state the acceptance criteria.
2. Prefer the smallest reversible intervention.
3. Work on an isolated `development/*`, `feature/*`, `repair/*` or `docs/*` branch. Never on the production branch, and never on a branch checked out on the production PC.
4. Add or update tests that represent the actual failure or acceptance criteria. Confirmed live defects become permanent regression tests.
5. Run typecheck, unit tests, production build, isolated database tests where relevant, and the desktop/iPhone screen check for UI changes. CI must pass on the exact commit.
6. QA independently reviews evidence and adversarial cases. The reviewer is not the creator: Claude ↔ Codex, or a separate review pass recorded as such.
7. For material architecture or governance changes, use peer executive review when available.
8. Fix review blockers.
9. Write the release record: commit, CI runs, binary hashes, migrations, reviewer, rollback tag, install and verification steps.
10. **Founder approval** of the release record. Database migrations, Observer installs, schedule changes and anything touching live money or trading need their own explicit approval.
11. Release by fast-forwarding the production branch to the approved commit and tagging it; the PC launcher picks up only release tags.
12. Verify production behavior after release with the steps in the record.
13. If the change worsens the measured outcome, roll back to the previous release tag and record why.

## Definition of done
The problem is resolved in production, the test evidence exists, the release record names creator, reviewer and approver, and rollback is known and tested.

## Amendment log
| Version | Date | Change |
|---|---|---|
| 1.0 | 2026-10-05 | Original (CI + deployment preview) |
| 1.1 | 2026-12-02 | Local production architecture, isolated branches, release records, founder approval of each release (A2) |
