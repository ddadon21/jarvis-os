---
name: fsbo-enrich
description: On Dwight's PC, use Agent Reach to read Zillow FSBO listings and collect what the nightly lead run can't get (owner/listing phone, days on market, views/saves, full description, "no agents"/"buyer's agent" lines), then save it for the nightly run. Use when Dwight says "fill the FSBO phones", "enrich leads", or the PC schedule runs it. Argument: how many leads (default 20) or a list of addresses.
---

# FSBO enrichment (runs on Dwight's PC only)

Requires Agent Reach (`agent-reach`) on this PC. Read-only toward everyone: never call, text, email,
message or log in on Dwight's behalf. Never mark anything DNC-checked; that stays FALSE until Dwight
or Annie checks the number.

1. **Which leads.** If Dwight gave addresses, use those. Otherwise open the master Claude Sheet
   "Gwinnett Seller Leads" (https://claude.ai/artifact/MhrA1b7tcEP25nWeHbAuA7) with the Claude Docs tool,
   take today's tab: the newest "<Mon D> Leads" tab dated today or earlier (a future-dated tab is tomorrow's, built ahead; skip it), and pick every row (FSBO and rentals) whose Owner Phone, Days on
   Market, Views or Saves is blank, TBD or "not confirmed". Limit to the number asked for (default 25).
   Unattended run (scheduled) and no Claude Docs tool → stop and log that; never guess addresses.
2. **Read each listing.** Web search often misses the exact listing; the route that works is
   `agent-reach read "https://www.zillow.com/homes/<address with dashes>_rb/"` (e.g.
   `1119-Nimblewood-Way-Stone-Mountain-GA-30088_rb`). If that lands on a search page, open the
   matching home link from it. One listing at a time; a few seconds between reads; stop on a block or
   CAPTCHA and report it instead of retrying hard.
3. **Collect facts only** (blank if not shown, never guessed):
   `address, city, zillowUrl, listedBy ("Property Owner" or agent name), phone, daysOnMarket,
   dateOnMarket, views, saves, price, priceHistory (short), description (full), ownerLoves (the
   "What the owner loves" text), flags` where flags lists exact phrases found such as "no agents",
   "will pay buyer's agent", "buyer's agent commission", "as-is", "motivated", "price reduced",
   "relocating", "estate", "tenant occupied", plus `readAt` (ISO time) and `source: "Zillow via Agent Reach"`.
   If the listing is no longer FSBO (listed with an agent) or is off market, record that in `flags`.
4. **Save locally only:** write `leadgen/enrich/YYYY-MM-DD.json` (New York date) as
   `{ "readAt": ..., "leads": [...] }`. This folder is git-ignored: **never commit or push seller
   phone numbers to git.**
5. **Put the facts in the master lead sheet** (where the 7:27 AM run looks): if a Claude Docs tool can
   open the Claude Sheet "Gwinnett Seller Leads" (https://claude.ai/artifact/MhrA1b7tcEP25nWeHbAuA7),
   find each lead's row in that same tab and fill only blank / TBD / "not confirmed" cells.
   **Find columns by their header names in row 1, never by letter** (tabs differ: newer tabs have a
   "Comps (recent sales)" column, which shifts Views and Saves one column right). Fill "Days on Market",
   "Owner Phone", "Views", "Saves"; add the listing facts and flags to "Notes", keeping the note ending
   "Possible angle: …". Credit "Zillow listing (Agent Reach, <date>)". Leave "Comps (recent sales)" to the
   cloud run. "DNC Checked" stays FALSE. If a header isn't found, stop and report it instead of guessing. Never touch Annie's Google Sheet (the morning run copies the tab there).
   No Claude Docs tool on this PC → don't improvise: show Dwight the table so he can paste it to Claude
   in the JARVIS chat, which fills the sheet.
6. Report a short table: address · phone · days · views/saves · flags, plus anything blocked.
