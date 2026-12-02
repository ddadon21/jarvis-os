# Development, testing and production: release architecture

**Canonical source** for branches, releases, rollback, migrations and Observer releases. SOP-003, CLAUDE.md and AGENTS.md reference this file instead of repeating it.
**Status:** approved direction (founder, 2026-12-02); the launcher and CI changes in §4–§5 still need a separate release approval.

## 1. Problem
- Dwight's PC runs whatever branch is checked out, and `scripts/start_jarvis_local.py` runs `git pull --ff-only` on every start.
- `scripts/fsbo-nightly.ps1` *also* pulls at 4:40 and 6:30 every morning. Code can arrive on the production machine with no review, and the next launcher start builds and runs it.
- Since 2026-12-01 the PC is checked out on `development/hjv-observer-stage04`, so development *is* production today.
- The web CI (`build-jarvis-web.yml`) does not run on the production or development branches at all. Only the Observer CI does, and only when C# files change.

## 2. Environments
| Environment | Where | Purpose |
|---|---|---|
| Development | Claude Code / Codex cloud sessions, local clones | Build and unit-test changes |
| Test | GitHub Actions (web + Observer), isolated PGlite, synthetic browser checks | Automated verification on every push |
| Staging | A second local JARVIS on a different port/checkpoint dir, or a later always-on staging host | Founder looks at a release candidate before it goes live |
| Production | Dwight's PC (and later the always-on runtime) | Live operations |

## 3. Branches
| Branch | Role | Who pushes | Checked out on the PC? |
|---|---|---|---|
| `claude/vibrant-turing-xl9x8l` | **Production.** Name kept so the PC's tracking and scripts keep working | Release only (fast-forward of an approved candidate) | **Yes, always** |
| `development/integration` (new) | Long-lived integration branch; release candidates are cut from here | Engineering sessions, after review | Never |
| `development/<stage>` e.g. `development/hjv-observer-stage04` | Stage work | Engineering sessions | Never (after the transition in §8) |
| `feature/<name>`, `repair/<name>` | Single changes | Engineering sessions | Never |
| `docs/<name>` | Documentation | Engineering sessions | Never |

Rules:
- No force-pushes.
- Production moves only by fast-forward to a reviewed, tested, approved commit, never by direct commits.
- PRs are used for releases and reviews when the founder asks for them.

## 4. Launcher audit and change (needs release approval)
| Today | Risk | Proposed |
|---|---|---|
| Pulls the checked-out branch on every start | Any branch on the PC becomes production | Launcher refuses to auto-pull unless HEAD is on the production branch; prints a warning otherwise |
| Pulls the branch tip | Unreleased commits on production would ship | Pull only up to the newest **release tag** (`release/web-YYYY.MM.DD-N`); the tip of the branch is ignored |
| `fsbo-nightly.ps1` pulls at 4:40/6:30 | Code changes land at 4 AM unattended | Remove the pull from the lead script; only the launcher updates code |
| Rebuilds when the fingerprint changes | Fine | Keep; also print the release tag and commit in JARVIS STATUS |
| No rollback command | Manual git needed | `--version <tag>` checks out a release tag; `--rollback` returns to the previous tag |

## 5. Automated testing (needs release approval)
- Extend `build-jarvis-web.yml` to run on `claude/vibrant-turing-xl9x8l`, `development/**`, `feature/**`, `repair/**`. Each run covers typecheck, tests, production build, and the isolated PGlite integration tests.
- Keep `build-jarvis-observer.yml` on the same branch patterns.
- A release candidate needs green web and Observer runs on the exact commit.

## 6. Release record (one file per release: `docs/releases/YYYY-MM-DD-<tag>.md`)
1. Tag, commit, and the commits included since the last release.
2. CI run links (web, Observer), PGlite result, screen-check result.
3. Observer binary: version, embedded commit, SHA-256 of the exe and zip.
4. Database migrations included (normally none). Each needs separate founder approval and an activation cutoff.
5. Reviewer (creator ≠ approver, SOP-003) and founder approval with date.
6. Install steps, verification steps after install, and the rollback tag.

## 7. Observer release management
- **Every Observer build needs a new version number.** Today `ced0294`, `2b2fbd9` and later commits all report `1.1.21`, the same as the installed build from `42ec283`. The embedded commit tells them apart, but the version must too. The next Observer release takes a new version.
- Install from the CI artifact only.
- Keep the previous exe beside it for rollback.
- Back up `%LOCALAPPDATA%\JarvisObserver` before install. The Stage 01 backup procedure is the template.

## 8. PC transition plan: development → production branch (needs approval to execute)
Goal: move the PC to the production branch with **zero code change**, so nothing rolls back.

**Facts (2026-12-02):**
- Production `claude/vibrant-turing-xl9x8l` is at `9a68e80`.
- Development `development/hjv-observer-stage04` is at `9cc9d64`.
- `9a68e80` is an ancestor of `9cc9d64`, so development contains every production commit, plus:
  - Stages 01–03 web (`ced0294`)
  - Stage 04 and its review fixes (`2b2fbd9`, `fc5dba1`)
  - the private calendar, THIS WEEK row and Finances lock (`6465c2f`)
  - the lead header fix (`9cc9d64`)
- The PC last reported `6465c2f`, then pulled `9cc9d64` on the next run.

Steps:
1. **Verify on the PC:** run `git rev-parse HEAD` and `git status --short`. Expect `9cc9d64` and only the pre-existing `package-lock.json` change.
2. **Release candidate = `9cc9d64`:**
   - Run the full checks: web tests, build, PGlite, screen check, Observer CI.
   - Write the release record.
   - Note that the Stage 01 migration is **not** included. Sync stays off.
3. **Founder approves the record.**
4. **Fast-forward production** to `9cc9d64` and tag `release/web-2026.12.0X-1`.
5. **On the PC:**
   - `git checkout claude/vibrant-turing-xl9x8l`, then `git pull --ff-only`. HEAD is still `9cc9d64`, so the build fingerprint is unchanged and nothing is rebuilt or restarted.
   - Verify `git rev-parse HEAD` = `9cc9d64`.
   - Check the launcher status page and that the phone loads.
6. **Afterwards:** development branches never go on the PC again. Apply the launcher change (§4) as the first release under the new process.

**Rollback:** `git checkout development/hjv-observer-stage04`. It's the identical commit, so it's instant.

**What could fail:**
- The PC has local edits beyond `package-lock.json`. Step 1 catches it; stop and review.
- The local production branch on the PC has diverged. Use `git checkout -B claude/vibrant-turing-xl9x8l origin/claude/vibrant-turing-xl9x8l` only after the founder reviews.

## 9. Owner authentication (requirement before any always-on or remote access)
- `JARVIS_OWNER_PASSCODE` must be set in `.env.local` on every production host. Without it, middleware treats every request as the owner (`lib/owner-auth.ts` `ownerAuthRequired`).
- Tailscale is network access, not authentication.
- Set `JARVIS_SESSION_SECRET` (≥16 chars) so sessions survive a passcode change only when intended.
- **Verification:** a private browser window on the phone must land on `/login`, and `/api/trading/state` without a cookie must return 401.
- **Status:** unconfirmed (founder to check). Never paste the value into chat or git.
