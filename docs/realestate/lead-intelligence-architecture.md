# Lead Intelligence: target architecture and transition (Amendment A5, design)

**Status:** design approved for planning and isolated development (founder, 2026-12-02). The live morning operation (`leadgen/PLAYBOOK.md`) stays exactly as it is until a separately approved cutover. No live migration, schedule change or sheet replacement is authorized by this document.

## 1. Problem
- The operation produces real value: daily vetted FSBO and landlord leads for Ms. Annie.
- It stops when Claude usage runs out.
- Its master data lives in a Claude artifact that JARVIS's own employees cannot read.
- Outcomes (calls, appointments, closings) are barely captured, so the system can't learn which leads produce business.

## 2. Target flow
```
Approved data sources → Lead workers → Supabase (system of record) → Qualification + QA → Google Sheet (Annie's view) + Gmail DRAFT → Outcome tracking → back into scoring
```
- **Lead Intelligence** (`DEAL_FINDER`) is the employee: it owns the daily batch, reviews exceptions and writes the notes.
- Deterministic workers do the rest (see `docs/company/engineering/runtime-independence.md` §2).

## 3. What needs AI and what doesn't
| Task | Approach |
|---|---|
| Discovery (new FSBO / rental candidates) | Deterministic search of authorized sources + dedupe against history |
| Listing data (phone, days, views, saves, price history, status) | Deterministic parse of the listing read |
| Availability QA | Deterministic status field |
| Duplicates | Deterministic: normalized address + Zillow property ID across all history |
| Comps | Deterministic query + formatting |
| Owner / tenure / corporate-landlord signals | Deterministic rules (listed-by name patterns, purchase dates, playbook signals) |
| Score + Hot/Warm/Watch/Dead | Deterministic, versioned scoring rules, with every signal shown |
| "Possible angle" note | Runtime model API, capped budget, template fallback |
| Edge cases (contradictory data) | Flag for review; the model may summarize, never decide alone |

## 4. Data sources, access and limits (must be resolved before cutover)
| Source | Access | Limits and risks |
|---|---|---|
| Zillow via Agent Reach (PC) | Reads public listing pages from Dwight's PC | **Automated reading of Zillow may conflict with Zillow's terms of use**: founder decision required. Rate-limit, back off on CAPTCHA, never log in on Dwight's behalf. If not acceptable, use only authorized sources |
| Zillow connector (MCP) | Authorized tool, today available to development sessions | Can't open active listings; search + sold comps only; not yet available to runtime |
| County tax records (qPublic etc.) | Public web | Per-county formats; some block automation |
| Gwinnett legal notices | PDFs dropped into `leadgen\inbox` | Existing Python worker |
| Annie's MLS | Through Annie only | Not automated |

DNC: phones are stored with `dnc_status = UNCHECKED` until checked; delivery shows "not DNC-checked" exactly as today. **No contact with any seller, ever.**

## 5. Supabase schema (proposed; migration file drafted later, **not applied**)
All tables use `workspace_id` row-level security like the existing `jarvis_*` tables. Seller phones are readable only by the service role and the owner; never exposed to the anon key.

| Table | Purpose | Key columns |
|---|---|---|
| `lead_properties` | Stable identity per property | `id`, normalized address, `zpid`, county, beds/baths/sqft/year, first_seen_at |
| `lead_listing_observations` | Every listing read (history, never overwritten) | property_id, observed_at, source, status (FSBO/agent/pending/sold/rented/off), price, days_on_market, views, saves, description, flags[], raw_ref |
| `lead_contacts` | Contact details with provenance | property_id, kind (owner/manager/listing), name, phone, mailing_address, source, confidence, `dnc_status`, dnc_checked_at |
| `lead_comps` | Comparable sales used | property_id, comp address, price, sqft, sold_at, source, pulled_at |
| `lead_qualifications` | Each scoring result (versioned) | property_id, batch_id, scoring_version, signals JSON, grade, reasons, note, note_model, created_at |
| `lead_batches` | A day's list (replaces "Nov 27 Leads" tabs) | batch_date, status (BUILDING/QA/READY/DELIVERED), counts |
| `lead_batch_items` | Lead ↔ batch, with replacement links | batch_id, property_id, position, replaced_by, drop_reason |
| `lead_deliveries` | What went to Annie and when | batch_id, sheet_tab, gmail_draft_id, sent_detected_at (from Gmail), approved_by |
| `lead_outcomes` | Annie's results | property_id, contacted_at, result (interested/call back/no answer/…), appointment_at, listing_signed_at, closed_at, notes, source (Annie sheet / founder) |
| `lead_revenue` | Attribution | property_id, closing_id, fee, received_at, verified (bool) |
| `lead_events` | Audit trail | entity, entity_id, action, actor (employee/worker/founder), at, before/after |

## 6. Migration of existing data (planned, not authorized)
1. Export every tab of the Claude master sheet ("Nov 19 Leads (sent)" through "Dec 1 Leads", Candidates, Revisit Later, Church Buildings, Lead Agent Notes) to versioned JSON in the PC's git-ignored `leadgen/export/`. Phones never go to git.
2. Dry-run import into a **staging** Supabase schema:
   - Dedupe by normalized address + zpid.
   - Each tab becomes a `lead_batch` with its historical status.
   - Notes become `lead_qualifications` with `scoring_version = "manual-2026-11"`.
   - Comps go to `lead_comps`.
3. Reconcile counts row by row (every source row is accounted for: imported, merged duplicate, or rejected with a reason). The founder reviews the report.
4. After approval: apply the migration and import to production Supabase. The Claude sheet becomes read-only history; Annie's Google Sheet stays her workspace.

## 7. Shadow mode (before any cutover)
- The new pipeline runs in parallel for **10 weekdays**, writing to Supabase and a private "shadow" sheet only. No Annie copy, no draft, no emails except a daily comparison to Dwight.
- Compare against the live operation on:

| Metric | Target to pass |
|---|---|
| Accuracy (phone, days, status vs. manual spot-check of 5 leads/day) | ≥ live operation |
| Completeness (vetted fields filled) | ≥ live operation |
| Availability errors (dead lead delivered) | 0 |
| Duplicate leads | 0 |
| Grade agreement with the live run | ≥ 85% (differences reviewed) |
| On-time (ready by 7:45) | 10/10 days |
| Claude Code usage | 0 |
| Model API cost per day | Measured, under the approved budget |
| Processing time | Measured |

**Cutover** (separate approval): switch delivery to the new pipeline. Keep the old steps available for 2 weeks as rollback, then retire the Claude-based triggers.

## 8. Outcome loop
- Annie's call columns are read (existing read-only access) into `lead_outcomes` daily.
- Weekly report: delivered → contacted → appointments → listings → closings, by lead type and signal.
- Scoring changes are proposed from outcomes and tested as challenger vs. champion on past batches before adoption.

## 9. Cost, failure and recovery
| Item | Cost (to verify) | Failure | Recovery |
|---|---|---|---|
| Python worker on PC | None beyond the PC | PC off/asleep | Tasks wait; alert at 6:35; manual rerun command |
| Always-on worker host | See runtime-independence §4 | Host outage | Alert; PC can run the same worker |
| Model API for notes | Small per lead; budget capped | API down / budget hit | Template note, flagged |
| Supabase | Current plan | Outage | Workers pause and alert; no partial writes (transactions) |
| Google APIs | Free tiers | Token expiry | Alert to re-authorize |
