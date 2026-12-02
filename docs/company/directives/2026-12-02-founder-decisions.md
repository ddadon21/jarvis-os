<!-- Founder decisions on the 2026-12-02 vision assessment. Recorded as given; do not edit. -->

# Founder decisions — 2026-12-02

**Authority:** Dwight Johnson, Founder. **Responds to:** `../vision-assessment-2026-12-02.md`.

| Recommendation | Decision |
|---|---|
| Separate development and production | Approve |
| Save master company documents | Approve on separate documentation branch |
| A1 — Constitution values preamble | Approve |
| A2 — Local release SOP | Approve |
| A3 — Department structure | Approve as target architecture |
| A4 — Shared Claude and Codex rules | Approve |
| A5 — Lead pipeline redesign | Approve planning first |
| Supabase lead storage | Approve architecture and migration planning |
| Independent Python lead worker | Approve isolated development |
| Existing trading strategy statements | Keep unverified |
| Always-on infrastructure | Approve research and architecture planning |
| Live infrastructure changes | Separate approval required |

**Key principles stated with these decisions:**
1. Employees cannot depend on Claude subscription limits; Claude Code and Codex are development tools.
2. Company knowledge and operational data belong to HJV: Supabase is the primary structured operational database, Obsidian supports institutional knowledge, and Google Sheets is a delivery and collaboration interface where appropriate.
3. Development and production are separate; no development session may risk disrupting revenue operations.

**Further instructions:**
- Push the documents to `docs/hjv-master-vision`, not to the branch running on the PC.
- Do not switch the PC's branch until the target contains all required functionality (Observer, calendar, finance lock, lead improvements), and provide the exact transition plan first.
- Existing strategy descriptions are historical context only and never authorization for indicators, EAs or execution.
- Report Observer status as implemented / committed / independently reviewed / tested / installed / running / live validated.
- Audit Vercel-named dependencies before recommending any replacement.
- Design a hybrid local + always-on architecture; no purchases or migrations yet.
- Build the employee operating system after reliability and revenue stabilization.
- Every significant recommendation explains: problem, value to HJV, what exists, what changes, dependencies, cost, failure modes, verification, recovery.

**Execution order:** documents → amendments → dev/prod transition plan → Observer release status → owner authentication → lead worker + Supabase design → Observer Stages 05–08 → employee OS → remaining roadmap.
