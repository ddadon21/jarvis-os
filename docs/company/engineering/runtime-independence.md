# Runtime independence: subscriptions, Vercel dependencies and always-on design

**Status:** audit + design (founder-approved for research and planning, 2026-12-02). Nothing here changes live operations.
**Principle (founder):** Claude Code and Codex build HJV; they must not be what keeps HJV running. Where intelligence is needed, use runtime model APIs with budgets and fallbacks; where it isn't, use deterministic software.

## 1. Audit: what each live operation depends on
| Operation | Runs on | Depends on an interactive AI subscription? | Evidence | Verdict |
|---|---|---|---|---|
| FSBO enrich 4:40 | PC Task Scheduler → `scripts/fsbo-nightly.ps1` → `claude -p` + Agent Reach | **Yes** (Claude Code login and usage limit) | Failed Nov 30 and Dec 1 when the limit was reached (0xC000013A) | **Remove dependency** |
| Lead QA 6:30 | Same script, `-Mode qa` | **Yes** | Same | **Remove dependency** |
| Lead processing 5:47 | Claude cloud scheduled task bound to one Claude Code session | **Yes** (session + usage) | Trigger `trig_016uAD6GbuZeQUNdUrYtuexa` | **Remove dependency** |
| Final review + Annie draft 7:54 | Claude cloud scheduled task (same session) | **Yes** | Trigger `trig_01CWqZAge6bWuT1iTShXVwaU` | **Remove dependency** |
| Lead status emails / ntfy | Claude Gmail connector | **Yes** | Sent from cloud runs | **Remove dependency** (JARVIS has its own `lib/notify.ts`) |
| Workforce agents (Supervisor, Trading Observer, Lead Generator) | Local JARVIS via AI SDK with `ANTHROPIC_API_KEY` / `OPENAI_API_KEY` | No (pay-per-use API keys) | `lib/workforce-agents.ts`, `lib/jarvis-models.ts` | Independent ✔. **No spending budget enforced:** add one |
| 24/7 workforce loop | Local JARVIS, `workflow` package | No | `workflows/jarvis-workforce-loop.ts` | Independent ✔ (stops when the PC is off) |
| Observer reading | Windows Observer (deterministic C# + local OCR) | No | `desktop/JarvisObserver` | Independent ✔ |
| Observer chart vision fallback | Local JARVIS → AI providers via API keys / AI Gateway | No | `app/api/trading/observe-frame/route.ts` | Independent ✔ |
| Executive sessions (GPT ↔ Claude) | Local JARVIS via API keys | No | `lib/executive-session.ts` | Independent ✔ |
| Legal-notice lead worker | PC Python | No | `leadgen/` | Independent ✔ |
| Pulse + learning crons | Defined in `vercel.json` only | No, but **probably not running at all locally**: nothing on the PC calls `/api/cron/*` | `vercel.json`; no local caller found | **Verify on PC; then schedule locally** |
| Weekly SOP audit, morning PR check, Twilio reminder | Claude cloud scheduled tasks | Yes | Listed triggers | Acceptable: development/oversight tools, not operations |

## 2. Transition plan for the lead operation
| Step | What | Needs AI? | Runs on |
|---|---|---|---|
| Listing read (phone, days, views, saves, history, description, status) | Python worker calls the `agent-reach` CLI and parses the page | No | PC (Agent Reach lives there) |
| Comps | Deterministic query of an authorized comps source; format rows | No | Always-on worker or PC |
| Scoring / grade | Deterministic signals already defined in `leadgen/PLAYBOOK.md` (days, cuts, ownership length, corporate landlord, recent buy, "no agents") in `lib/lead-workflow.ts` | No | Always-on worker |
| Opportunity note ("Possible angle") | Runtime model API with a per-run budget; template fallback if the budget is spent or the API fails | **Yes**, small | Always-on worker |
| Listing-live QA | Same Python worker, status field only | No | PC |
| Annie's Google Sheet copy | Google Sheets API (needs `spreadsheets` write scope; today JARVIS has read-only) | No | Always-on worker |
| Annie's Gmail draft | JARVIS's own Google OAuth, which **already has `gmail.compose`** | No | Always-on worker |
| Dwight status email + ntfy | `lib/notify.ts` | No | Always-on worker |
| Schedules | Supabase `pg_cron` or the always-on host's scheduler; Windows Task Scheduler only for PC-bound steps, calling Python directly (no `claude`) | No | Both |

Shadow mode, metrics and the data model are in `docs/realestate/lead-intelligence-architecture.md`.

## 3. Vercel-named dependencies
| Area | What it actually depends on | Works locally? | PC off? | External service? | Recommendation |
|---|---|---|---|---|---|
| Runtime cache (`lib/runtime-cache.ts`, `@vercel/functions`) | Locally a shared in-memory `Map` on `globalThis`; Vercel's cache only when running on Vercel | Yes | N/A (in-process) | No | **Keep.** No advantage to replacing; it's already a local cache |
| Workforce loop (`workflows/jarvis-workforce-loop.ts`, `workflow` package; inspector via `npx workflow web`) | Workflow DevKit running inside the local Next server with local state | Yes (launcher shows WORKFLOW ENGINE online) | Stops | No | **Keep for now.** Re-evaluate when the employee task system (Supabase queue + worker) replaces the loop |
| Observer chart vision (`observe-frame` route) | Vercel **AI Gateway** (`AI_GATEWAY_API_KEY`, default model Gemini Flash) plus direct OpenAI and Anthropic fallbacks | Yes, needs internet and the key | N/A | **Yes: AI Gateway (paid, Vercel account)** | **Keep** while it works: it's a model router, not hosting. Vision is only a fallback when local OCR can't read. Revisit if cost or reliability is worse than direct providers |
| Pulse web search (`lib/jarvis-pulse.ts`, `gateway.tools.exaSearch`) | AI Gateway tool | Yes, with key | N/A | Yes | Keep; pulse scheduling is the real gap (§1) |
| `vercel.json` crons | Vercel hosting | **No** | n/a | n/a | Replace with local or always-on scheduling (§1) |
| Vercel hosting | n/a | n/a | n/a | n/a | Historical; not used |

## 4. Hybrid always-on architecture (design only; no purchase or migration approved)
**Stays local (PC):** Windows Observer and TradingView screen reading; device automation and local apps; Agent Reach reads (until a cloud-safe source exists); private files and the Obsidian vault.

**Moves to an always-on runtime:** task queue and scheduler; Chief of Staff coordination; lead scoring, notes, delivery and notifications; monitoring and alerts; reporting; knowledge retrieval over Supabase; research workers; approved database jobs.

**How they talk:** Supabase is the shared state.
- The PC runs a small local agent that claims PC-only tasks (e.g. `listing_read`) from the Supabase queue and writes results back.
- If the PC is off, those tasks wait as `BLOCKED: device offline`, and the monitor alerts Dwight once. Everything else keeps running.

**Hosting options to evaluate.** Prices are typical published entry tiers and **must be verified before any decision**.

| Option | Fits | Rough cost | Trade-offs |
|---|---|---|---|
| Supabase scheduled jobs (`pg_cron`) + Edge Functions | Schedules, light jobs; Supabase is already in use | Included in the current plan up to limits; Pro tier if limits are hit | No long-running Python; Deno runtime |
| Small container host (Railway / Render / Fly.io) | Node + Python workers, always on | ~$5–10/month per small service | One more vendor; simple deploys from GitHub |
| Small VPS | Full control, cheapest for always-on | ~$5/month | We maintain the OS, security patches and backups |

**Leading candidate (to validate):** Supabase for state and schedules, plus one small container host for the Node/Python workers, with the PC as a device agent.

**Success criteria:**
- A 3-day test with the PC switched off produces the lead deliveries and reports, with zero use of Claude Code.
- PC-only tasks are queued and alerted, never silently lost.

**Failure modes to design for:**
- provider outage
- model API outage (template fallback)
- Supabase outage (workers pause and alert)
- PC offline
- credential expiry (OAuth refresh alert)
