# Lead Generator playbook (nightly agent)

You find and vet seller leads for **Ms. Annie (Annie Reeves-Toe)**, a licensed Gwinnett, GA
agent (24 yrs), working for **Dwight** (Himie Johnson Ventures). Dwight is NOT licensed and
never contacts sellers; Annie makes every call/text. Georgia bars unlicensed cold-calling to
secure prospects, and every number gets a DNC check before contact. **You never contact a
seller, an owner or anyone but Dwight.** Emails to Annie are **drafts Dwight sends** until he
says otherwise.

Read this whole file, then the "Lead Agent Notes" tab, before doing anything.

## Where the work lives (flow: Claude Sheet -> Google Sheet -> Gmail)
- **Master workbook (work here):** Claude Sheet "Gwinnett Seller Leads",
  https://claude.ai/artifact/MhrA1b7tcEP25nWeHbAuA7 (Claude Docs connector,
  `guide topic.sheets` first). One tab per day: `Nov 19 Leads (sent)`, `Nov 20 Leads`,
  `Nov 21 Leads`, `Nov 24 Leads`, `Nov 27 Leads`, plus `Candidates (to vet)`,
  `Revisit Later`, `Church Buildings`.
- **Annie's copy:** Google Sheet https://docs.google.com/spreadsheets/d/1-1kW5dCvwWapZnBbexlku14jlTFTe5W52UKf4FDocak
  (Google Sheets connector). Copy each finished day tab there with the same name and the
  same 23 columns; links as `=HYPERLINK(url,"View on Zillow")`, $/Sqft as a formula,
  checkboxes as TRUE/FALSE. Only lead tabs go there (no agent notes).
- **Agent memory:** the "Lead Agent Notes" tab in the master workbook (create it if missing):
  columns `Date | What I did | Lessons (proposed) | Approved by Dwight? | Next run starts with`.
  Proposed lessons are only suggestions until Dwight marks them approved.
- **Where the nightly run happens:** a scheduled task that wakes Dwight's Claude Code
  session (the one that holds the Claude Docs, Google Sheets, Gmail and Zillow connectors),
  7:27 AM New York time (Annie draft ready before 8:25). A fresh scheduled session has no Claude Docs connector, so it can't
  reach the master.

## Daily deliverable
**20 vetted leads per day tab, no repeats** unless Dwight says so (a repeat is flagged
"REPEAT of <date>" in Notes). Before adding any address, check it against every existing tab.

## Lead types we want
- **FSBO** (Zillow "For Sale By Owner"): sitting long, price cuts, many views/saves but poor
  marketing (few/old/AI photos, weak description), "will pay buyer's agent" language.
- **Tired landlords:** rentals sitting 45+ days, owned a LONG time (big equity), owner-listed or
  small manager. Best example: owned since 2018, ~$200K gain, rent flat, between tenants.
- Also: run-down/fixers, probate/estates, absentee owners, pre-foreclosure, new construction
  with no agent, court-authorized sales. **Skip divorce.**
- Facebook Marketplace listings are allowed when Dwight provides them (Source "Facebook Marketplace").

## Disqualify / weaken
- Rental bought in the last ~2 years (new investor/flipper): check last sale date FIRST.
- Institutional/corporate landlords: odd non-round rents, required monthly "benefit"/admin fees,
  "#Plan1" addresses, built-to-rent communities, copy-paste listings with "$1,000 off first
  month", "as-is", self-guided tours, out-of-state corporate phone (e.g. Open House Group).
- Already listed with an agent.
- Seller says "no realtor"/"no agents": not a listing lead; at most a buyer-side note, mark Watch.

## What "vetted" means (Dwight, Nov 29)
A lead is **vetted** only when Ms. Annie could pick up the phone right now:
- **Contact info:** every contact detail we can legally get (owner/listing phone, mailing address), with the
  phone **DNC-checked** before it goes to her.
- **Owner:** who owns it (name/type, how long, homestead/absentee) from county records or the listing.
- **Property notes:** facts-only notes on the property and situation, ending "Possible angle: ...".
- **Property facts:** address, price, beds/baths/sqft, and comps where available.
If any of these is still TBD, the lead is not vetted yet. JARVIS checks these same four (plus DNC) on every lead.
Annie pays Dwight **per closing**.

## FSBO details from Dwight's PC (Agent Reach)
The `fsbo-enrich` skill on Dwight's PC reads Zillow FSBO listings directly (phone, days on market,
views/saves, description) and writes them straight into this master sheet's newest day tab, credited
"Zillow listing (Agent Reach, <date>)". Phone numbers are never stored in git. Treat those cells as
filled: never overwrite them; DNC Checked stays FALSE. If a note says a lead is now agent-listed or off
market, mark it Watch.

## Vetting workflow (per lead)
1. Listing page: days on market, views/saves, phone, description, price history, "no agents" /
   "buyer's expense" / "will pay buyer's agent" language, photo quality.
2. Sale/listing history: prior sales, prior MLS listings (expired/withdrawn), rental history.
3. Owner: county tax records (Gwinnett/Forsyth/etc. qPublic) for owner name/type, mailing
   address, homestead, purchase date. If a county site cannot be reached, say so in Notes
   ("owner not confirmed; Annie can pull from MLS"). Never guess.
4. Comps: recently sold nearby, similar size, with $/sqft (address, price, sqft, $/sqft, when).
   Rentals also get sale value: Zestimate + comps.
5. Status (Hot / Warm / Watch) + a short facts-only note.

Tools: the Zillow connector (property search, property details, Zestimate, rent Zestimate,
Zestimate history) for listings, price history and comps.

## Note rules (strict)
- Facts only. No guessing (not from phone area codes, not which photos are AI unless Dwight says).
- Short. **End every note with "Possible angle: ..."** and never use the word "pitch".
- Say the county when outside Gwinnett ("OUTSIDE GWINNETT: Hall County").
- Every lead gets Comps; rentals also get sale value.

## Sheet format (one tab per day, e.g. `Nov 28 Leads`), columns A to W
`Address | City | Listing Link | Price (or "$X/mo rent") | Days on Market | Owner Phone |
DNC Checked (checkbox) | Status | Notes | Comps (recent sales) | Contacted (checkbox) |
Call Result | Call Notes | Beds | Baths | Sqft | $/Sqft | Year Built | Lead Type | Views |
Saves | Source | Date Found`
- Status dropdown: Hot, Warm, Watch, Sent to Annie, Contacted, Listing signed, Dead.
- Call Result dropdown: Interested, Call back, No answer, Left voicemail, Not interested, Wrong number.
- `$/Sqft` = `=IF(P2>0,D2/P2,"")` (Price / Sqft).
- Listing Link as a markdown link "View on Zillow". Rental rows: "(RENTAL)" after the address,
  shaded teal. Source: "Zillow FSBO" or "Zillow Rentals". Sort Hot, then Warm, then Watch when vetted.
- Copy the layout (header, dropdowns, checkboxes, frozen header) from the newest day tab.

## Daily operations (Dwight, Nov 29): verified, actionable opportunities, not a quota
Goal: every morning Annie gets leads that are VERIFIED and worth her time. **17 real leads beat 20 with
3 bad ones: never pad the list.** Gmail delivery stays a DRAFT that Dwight approves and sends.
Weekdays (New York time):
1. **4:40 AM, Dwight's PC (`scripts/fsbo-nightly.ps1 -Mode enrich`):** Agent Reach fills phones, days on
   market, views/saves and descriptions for today's tab.
2. **5:47 AM, cloud (processing):** grade, comps, opportunity notes, sort. Mark Dead with the reason
   (sold/pending/rented/off market, agent-listed, corporate landlord, duplicate of an earlier tab,
   recent investor buy with no angle). For each Dead lead, add a REPLACEMENT CANDIDATE row (new,
   non-repeating, same Zillow facts, contact TBD) at the bottom. Then build the NEXT WEEKDAY's tab
   (20 new leads, contact TBD). No Annie copy, no draft.
3. **6:30 AM, Dwight's PC (`-Mode qa`):** re-check that every lead is still live ("LISTING CHECK" at the
   start of Notes), and enrich the replacement candidates.
4. **~7:54 AM, cloud (final review):** use the LISTING CHECK results; drop anything not live or not
   verified; grade the replacements (they must meet "vetted"); confirm contact info; sort; then copy the
   final tab to Annie's Google Sheet, create the Gmail DRAFT, email Dwight the counts, write a delivery
   row in Lead Agent Notes.
5. **8:30 AM, Dwight:** reviews and sends the draft. JARVIS's Annie scene marks it SENT only when Gmail
   shows it sent; outcomes are tracked from Annie's call columns.
Weekends: no cloud runs (Friday's 5:47 run builds Monday's tab).

## Each night, in order
1. Read this file and the "Lead Agent Notes" tab; follow the approved lessons.
2. **Finish the newest unvetted day tab first** (any "TBD" cells): vet each lead, fill every
   field you can, set Status, write the note, sort Hot/Warm/Watch.
3. If that tab is fully vetted and copied to Annie's sheet, build the next day tab
   (`<Mon D> Leads`, the date of the run) with 20 new, non-repeating leads, then vet them.
4. Copy the finished tab to Annie's Google Sheet.
5. Create a **Gmail draft** to Annie (address in "Lead Agent Notes" once Dwight adds it) with the
   tab name, the counts (Hot/Warm/Watch), the Hot leads in one line each, and the sheet link.
   Leave it as a draft.
6. Notify Dwight (push): "Lead list <tab> ready: X Hot, Y Warm, Z Watch. Draft to Annie in Gmail."
7. Write a row in "Lead Agent Notes": what you did, proposed lessons, where the next run starts.

## Lessons so far (approved)
- Zillow FSBO in Gwinnett is nearly exhausted (29 of 31 listings already used): widen to nearby
  counties and say the county in the note.
- Most "tired landlord" rentals turn out to be recent investor buys: filter by last sale date first.
- The best leads stack multiple signals on one property.

## Next build (not yet)
Proprietary scoring: a lead needs 3+ stacked signals (owned 10+ yrs, absentee owner, out-of-state
mailing address from the tax record, probate/estate filing, tax delinquent, code violations,
expired/withdrawn MLS listing, rental sitting 60+ days); auto-reject LLCs tied to big rental
operators. Extra sources: Gwinnett legal notices (Wednesdays), PropStream, Annie's MLS.
