---
name: fsbo-enrich
description: On Dwight's PC, use Agent Reach to read Zillow FSBO listings and collect what the nightly lead run can't get (owner/listing phone, days on market, views/saves, full description, "no agents"/"buyer's agent" lines), then save it for the nightly run. Use when Dwight says "fill the FSBO phones", "enrich leads", or the PC schedule runs it. Argument: how many leads (default 20) or a list of addresses.
---

# FSBO enrichment (runs on Dwight's PC only)

Requires Agent Reach (`agent-reach`) on this PC. Read-only toward everyone: never call, text, email,
message or log in on Dwight's behalf. Never mark anything DNC-checked; that stays FALSE until Dwight
or Annie checks the number.

1. **Which leads.** If Dwight gave addresses, use those. Otherwise take the newest "<Mon D> Leads" tab
   in Annie's Google Sheet (`1-1kW5dCvwWapZnBbexlku14jlTFTe5W52UKf4FDocak`) if a Google Sheets tool is
   available, and pick rows whose Lead Type/Source mentions FSBO / "by owner" and whose Owner Phone,
   Days on Market, Views or Saves is blank or TBD. No Sheets tool → ask Dwight to paste the addresses.
   Limit to the number asked for (default 20).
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
4. **Save** to `leadgen/enrich/YYYY-MM-DD.json` (today, New York time) as `{ "readAt": ..., "leads": [...] }`,
   merging with today's file if it exists. Then:
   `git add leadgen/enrich && git commit -m "FSBO details for <date> (Agent Reach)" && git push origin claude/vibrant-turing-xl9x8l`
   (pull/merge first if the push is rejected; never force). If pushing isn't possible, say so.
5. **If a Google Sheets write tool is available AND Dwight asked to fill the sheet:** fill only blank/TBD
   cells in Annie's newest tab — Owner Phone, Days on Market, Views, Saves — and append
   "Listing: <one-line summary of the description + flags>" to Notes. Never overwrite something already there.
6. Report a short table: address · phone · days · views/saves · flags, plus anything blocked.
