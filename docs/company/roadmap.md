# HJV roadmap (living)

**Canonical order and status of company engineering work.** Destination: `directives/2026-12-02-master-directive.md`. Decisions: `directives/2026-12-02-founder-decisions.md`. Short-term queue: `../NEXT.md`.
**Rule:** existing approved operations keep running throughout. Lead schedules, live migrations, service restarts, production branch switches, Observer installs and automated trading each need separate authorization.

| # | Work (founder order, 2026-12-02) | Status | Acceptance criteria | Detail |
|---|---|---|---|---|
| 1 | Secure the company documents | **Done**: `docs/hjv-master-vision` | Directive verbatim; assessment + registry living | this branch |
| 2 | Documentation amendments A1–A5 | **Drafted** on `docs/hjv-master-vision`; not merged to production | Founder reviews the diffs; merged in the next release | constitution.md, sop-003, operating-structure.md, CLAUDE.md, AGENTS.md, lead architecture |
| 3 | Development/production transition | **Planned** | PC on the production branch at the same commit, zero code change; launcher pulls release tags only; web CI on all branches | `engineering/release-architecture.md` §4–§8 |
| 4 | Verify Observer release status | **Done (by evidence)**; running state needs one PC check | Status grid filled with commits, CI runs, install state | `../trading/observer-handover.md` |
| 5 | Owner authentication | **Open**: founder to confirm `JARVIS_OWNER_PASSCODE` | Private window → `/login`; API without cookie → 401 | release-architecture §9 |
| 6 | Independent lead worker + Supabase design | **Designed**; isolated build next | Shadow mode 10 weekdays meets the metrics in §7 of the lead architecture, with zero Claude Code usage | `../realestate/lead-intelligence-architecture.md`, `engineering/runtime-independence.md` |
| 7 | Observer Stages 05–08 | 05 next (release record + cross-model review) | Stage criteria in the assessment §9 Phase B | handover |
| 8 | Employee operating system | **Planned** (after 3, 6 and Stage 06) | Phases D1–D5 | `engineering/employee-os.md` |
| 9 | Remaining master roadmap (C, E–K) | Gated by dependencies | Per phase | `vision-assessment-2026-12-02.md` §9 |

**Open founder decisions** (from the assessment, still pending):
- whether automated Zillow reading via Agent Reach is acceptable under Zillow's terms
- always-on host selection and budget
- Google Sheets write scope for Annie's sheet
- the cutover date after shadow mode
