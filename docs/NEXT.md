> Long-term order and status: `docs/company/roadmap.md` (canonical). This file is the short-term queue only.

# Next sessions (Dwight's list, updated Nov 28 2026 night)

## Done this session
- Design passes: Home, Trading, Life, Finances, Real Estate as modes of one JARVIS room (scenes, mini workforce,
  Floor, fullscreen, current-state strip everywhere, iPhone layouts); Work removed from the menu.
- Real Estate: nightly leads read from Annie's sheet, vetted checklist, outcomes, per-closing earnings.
- Finances: real balances (Plaid via ChatGPT + screenshots) and the Experian report; credit-first next move.

## Waiting on Dwight (quick, on the PC)
- Install Agent Reach in Claude Code on the PC (spare logins), then test one Zillow FSBO listing
  (owner phone + description). If it works: add a nightly PC step that fills Owner Phone + description.
- Install Observer 1.1.10 (laptop-screen fix + no Obsidian popup at startup).
- Real Estate → Leads → "Allow reading Annie's sheet" (and enable the Google Sheets API if asked).
- Install Observer 1.1.9 (fixes Ctrl+Alt+J on the laptop screen).
- `python -m pip install -r leadgen\requirements.txt` (Lead Generator shows BLOCKED without pypdf).
- Aidvantage student-loan balance (not in net worth yet); Annie's fee per closing.
- Weekly: paste a fresh ChatGPT/Plaid pull into chat (or build the paste box below).

## Still to build
1. Google Calendar in JARVIS: confirm it's connected, show events (Zoom/Discord invites), meeting.soon alert,
   "add this to my calendar" by voice/chat.
2. JARVIS core assistant: answers anything, navigates, adds to calendar and trading journal on request;
   Trading Observer writes trades into the journal automatically.
3. Company roles: Dwight = CEO/founder; who reports to whom; what reaches him directly.
4. Two new trading agents: Strategy/indicator builder, Execution (live orders behind staged gates).
   Dwight will bring direction from ChatGPT for the new agents. The Strategy agent should study trade
   videos + screenshots in the journal (jarvis_attachments, kind=video/image) against entries, stops and
   results; today nothing analyzes video yet.
5. Grok as a tool.
(Paste box: not wanted; use /finance-update. Clean-up: leave as is.)

## Dated
- Mon Nov 30: live-trade test (fill, live P&L, exit).
- Dec 15: Twilio number + texting registration (reminder scheduled).

## Voice: parked until the end
- After "Jarvis" there was no "Yes, Dwight?" acknowledgement.
- Speech tempo still slow.
- Said it can't open applications (PC control tool not reaching the Local Agent, or the model not calling it).
- Check first: is the realtime session actually opening (JARVIS APP log: "realtime" errors), or is the backup text path still answering?
