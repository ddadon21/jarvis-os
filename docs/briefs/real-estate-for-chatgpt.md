I'm redesigning the REAL ESTATE mode of my personal operating system, JARVIS. Help me write a full design prompt for my coding assistant, in the same style as the prompts I already gave it for Trading, Life and Finance. Use the context below; don't invent features or data JARVIS doesn't have.

## THE DESIGN STANDARD (already built; Real Estate must match it)
- One environment: a black room, a low deep-red ambient glow, and the JARVIS orb in the background. Real Estate is a **mode** of that room, like Trading, Life and Finance. It is not a separate app.
- Top left: "● JARVIS REAL ESTATE" opens a small dropdown for switching modes (Home / Trading / Work / Finance / Life / Real Estate).
- A current-state strip (my live trading position) sits at the top right on every page and scrolls sideways on the phone.
- Content lives in vertical full-screen **scenes**, like a PS5 menu. You move between them with the mouse wheel, trackpad, a swipe up or down on the phone, up/down arrows, and a dot indicator on the right. There's no tab bar.
- Style: no dashboard cards and no permanent side panels. Use spacious lines and numbers, small labels, plenty of air, and one strong number per scene.
- Bottom left: Control Center (settings: system, activity log, knowledge/Obsidian) and a fullscreen button.
- Bottom right: the **Mini Workforce**, a tiny living office where each AI agent sits at a desk. Clicking it opens the **Floor**, a full view of all agents. Each agent shows WORKING, ON STANDBY, BLOCKED or PAUSED and has a pause/play button.
- "● JARVIS" at the bottom expands into a command line, so I can ask questions about the current mode.
- Every number shows where it came from (live / manual / stale / not connected). JARVIS never fakes data.
- It must work well on iPhone: no sideways overflow, things stack vertically, and secondary views open as bottom sheets.

## WHAT EXISTS TODAY (real)
**1. The Lead Generator agent** (it shows on the Floor as "Lead Generator").
- It reads Gwinnett County, GA legal notices: probate/estate, pre-foreclosure, and tax-sale/delinquent.
- It drops anything it has already found and writes new leads in the same layout as my "Candidates (to vet)" sheet. The columns are: Address, City, Listing Link, Price, Beds, Baths, Sqft, $/Sqft, Area, First Read/Flags, Vetted?, Lead Type, Owner/Estate, Personal Representative, Rep. Mailing Address, Sale Date, Parcel, Source, Date Found, Repeat?
- Every night a scheduled Claude session fills my master lead sheet and copies the finished tabs to **Ms. Annie's** Google Sheet.
- Weekdays: it writes a Gmail **draft** to Annie, and **I** press send. Weekends: nothing goes to Annie, and I get the full list instead. My phone gets a push alert when leads are ready.
- Rules: JARVIS **never contacts sellers** and never sends to Annie without me.
- It can show BLOCKED when its local worker fails, and the Floor shows the exact reason.

**2. The current Real Estate page** (old dashboard style, to be redesigned).
- **Deal Criteria:** target areas, property types, min beds/baths/sqft, max days on market, year built, and max % of ARV. Saved on my device.
- **Deal Analyzer:** enter address, price, ARV, rehab and so on. It calculates max offer, estimated profit and ROI, and passes or fails the deal against my criteria.
- **Deal Pipeline:** saved deals with stages (including PASSED), ranked by profit.
- A placeholder that says "Deal Agent · not built yet".

**3. Not connected:** MLS/listing feeds (I have a Zillow connector in Claude, but JARVIS doesn't use it yet), comps and ARV sources, skip tracing, a CRM, and offer or contract tracking.

## MY TWO REAL ESTATE BUSINESSES (the page must keep them clear)
- **A. Lead generation for Ms. Annie:** find motivated-seller leads, then vet, deliver and track what Annie did with them. Revenue comes from that relationship.
- **B. My own deals (FIND → ANALYZE → OFFER → REHAB → SELL → PROFIT):** properties I might buy and flip myself.

## WHAT I WANT YOU TO DESIGN
Write the prompt so the coding assistant:
1. **Audits first.** Map every existing feature and data source (lead files, sheets, criteria, deals) to its new home. It must state what's real, what's manual and what's missing, and not fake anything.
2. **Builds Real Estate as a JARVIS mode with scenes.** Propose them, for example:
   - **OVERVIEW:** today's new leads, leads waiting to be vetted, deals in the pipeline, the best current deal, and the agent's last run.
   - **LEADS:** the Lead Generator's output as clean rows. Filter by type (probate / pre-foreclosure / tax sale), mark vetted / pass / send to Annie, and open a lead's detail sheet.
   - **ANNIE:** what was sent and when, the status of the draft (waiting for me to send), and her outcomes if we track them.
   - **ANALYZE:** the deal analyzer, with spatial number styling.
   - **PIPELINE:** my own deals by stage.
   - **CRITERIA:** my buy box.
   - Add or merge scenes if you see a better structure.
3. **Ties the page to the agent.**
   - The Lead Generator's state (working, standby, blocked with its reason, paused, last run, new-lead count) shows in Real Estate, not only on the Floor.
   - Pause/play and "run now" stay consistent with the Floor.
   - Leads flow agent → Leads scene → vetted → Annie or my Pipeline. Each handoff is visible.
   - Approval rules stay: the agent proposes, and I approve anything that goes out.
4. **Plans the future Deal Agent** (scores leads against my criteria and pulls comps and Zillow data) as a designed-for slot. It must not be faked.
5. **Defines the iPhone layout** for every scene, and **NON-NEGOTIABLES**:
   - no fake leads or prices
   - no contacting sellers
   - nothing sent to Annie without me
   - no permanent side panels
   - no mobile overflow
   - don't break the lead pipeline
6. Ends with an implementation order. It stops for my approval before touching any other mode.

Also list any questions you'd need me to answer first: for example, how Annie pays me, what "vetted" means, and which lead types matter most.
