---
name: nightly-lead-run
description: Run Dwight's nightly lead list for Ms. Annie end to end (master Claude Sheet → Annie's Google Sheet → Gmail draft → Dwight's email → phone alert). Use when the nightly scheduled task fires or Dwight asks for tonight's leads.
---

# Nightly lead run

1. Read `leadgen/PLAYBOOK.md` completely (it overrides anything assumed here), then the master's
   "Lead Agent Notes" tab. Follow approved lessons only.
2. **Weekend check** (New York time): Saturday/Sunday → do the vetting/building in the master, but
   NOTHING for Annie (no sheet copy, no draft). Email Dwight the full list instead.
3. `git pull`, then use `leadgen/enrich/*.json` (FSBO phones, days, views/saves, descriptions read on
   Dwight's PC by Agent Reach) to fill TBD cells, as the PLAYBOOK says. Then finish the newest unvetted day tab first; only then build a new "<Mon D> Leads" tab with 20 new,
   non-repeating leads (check every tab). Vet each lead until it meets **vetted** (PLAYBOOK): contact
   info with DNC check, owner, property notes ending "Possible angle: …", property facts and comps.
   TBD = not vetted. Never guess; write "not confirmed".
4. Weekdays: copy the finished tab to Annie's Google Sheet (same name and columns), then create a Gmail
   **DRAFT** to Annie (never send; the email guard blocks it anyway).
5. Email Dwight "JARVIS: lead list <tab> ready" with "X Hot, Y Warm, Z Watch" in the first line
   (JARVIS parses these counts) and anything blocked.
6. Short phone alert email to Dwight's ntfy address (from PLAYBOOK), same subject.
7. Add a row to "Lead Agent Notes".

Never contact a seller, owner or anyone but Dwight. JARVIS reads Annie's sheet every 30 minutes, so
keep the column headers exactly as they are.
