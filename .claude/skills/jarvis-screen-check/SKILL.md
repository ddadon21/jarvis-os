---
name: jarvis-screen-check
description: Visual check for any JARVIS UI change - production build, screenshots of every scene at desktop and iPhone sizes, horizontal-overflow and page-error audit. Use after changing any screen before telling Dwight it's done.
---

# JARVIS screen check

1. `npm run build` (must pass), then start it: `npx next start -p 3100` (background).
2. Run `node scripts/ui-check.mjs <mode…>` — modes: `home trading life finance realestate`.
   It visits `/home?mode=<mode>`, clicks through every scene (dot indicator), and saves
   `ui-check/<mode>-<desktop|phone>-<n>.png` at 1440×900 and iPhone 15 Pro Max, printing any
   horizontal overflow and page errors.
3. Pass = every line says `overflow 0` and `no page errors`. Look at the screenshots yourself:
   nothing clipped, nothing under the bottom controls that matters, numbers labeled with their source.
4. Show Dwight the key screenshots. Never commit the `ui-check/` folder.

Needs Playwright with Chromium (`npm i -D playwright && npx playwright install chromium` on a new PC).
