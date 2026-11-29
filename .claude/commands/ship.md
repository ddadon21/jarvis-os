---
description: Type-check, test, build, then commit and push JARVIS to Dwight's branch
---
Ship the current JARVIS changes:
1. `npm run typecheck`, `npm test`, `npm run build`. If any fails, fix it (never skip or disable a test) and rerun.
2. For UI changes, run the jarvis-screen-check skill first.
3. `git status` — make sure no secrets, `.env*`, `ui-check/`, `leadgen/out/` or `leadgen/data/` are staged.
4. Commit with a short plain-English message of what changed for Dwight, then
   `git push -u origin claude/vibrant-turing-xl9x8l` (on rejection: fetch + merge, never force).
5. Tell Dwight in two or three lines what changed and that `python scripts\start_jarvis_local.py` picks it up.
$ARGUMENTS
