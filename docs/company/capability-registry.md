# HJV capability registry

**Living document.** Last updated 2026-12-02 by Claude Code. Dependency audit: `engineering/runtime-independence.md`. Update it whenever a capability is added, verified, degraded or removed.

**States**
- **VERIFIED:** exercised and observed working, with the date and evidence.
- **CONFIGURED:** code and/or credentials exist; behavior not exercised recently.
- **DEGRADED:** exists but known to fail under current conditions.
- **PROPOSED:** does not exist.
- **HISTORICAL:** kept for reference; not part of the active architecture.

**Access** says who can use it:
- **DEV:** Claude Code / Codex development sessions.
- **RUNTIME:** JARVIS employees and workers while JARVIS runs.
- **FOUNDER:** Dwight directly.

A connection available to DEV is not available to RUNTIME unless listed.

## Employees (AI workforce)
| ID | Display name | Department (target) | State | Evidence / notes |
|---|---|---|---|---|
| `SUPERVISOR` | Supervisor → Chief of Staff (proposed) | Executive Operations | CONFIGURED | `lib/workforce-agents.ts`; verifies other agents' claims. CoS scope not built |
| `TRADING_OBSERVER` | Trading Observer | Trading & Quant | CONFIGURED | Read-only authority (`lib/jarvis-core.ts`). Prompt contains strategy statements pending founder confirmation |
| `DEAL_FINDER` | Lead Generator → Lead Intelligence (proposed) | Real Estate | CONFIGURED | Legal-notice worker + playbook |
| Strategy Researcher, Quant Developer, Risk & Validation, Execution Operator (disabled), Market Researcher, QA, Finance, Research, Systems/QA/Knowledge/Ops/Security | n/a | various | PROPOSED | Directive §07; create only with a real task and owner |

## Deterministic workers and schedules
| Worker | Runs on | State | Evidence |
|---|---|---|---|
| Local launcher (pull, build, start, status) | PC | VERIFIED 2026-12-01 | Founder screenshot: APP, DATABASE, AI MODEL, WORKFLOW ENGINE, LOCAL AGENT online |
| Workforce 24/7 loop | PC (`workflow` package) | VERIFIED 2026-12-01 | Launcher: "last cycle 8 min ago" |
| Windows Observer 1.1.21 | PC | VERIFIED running 2026-12-01 | Launcher status. Stage 01–03 C# changes built in CI, **not installed** |
| "JARVIS FSBO enrich" task 4:40 | PC Task Scheduler → `claude -p` | DEGRADED | Fails when the Claude usage limit is reached (0xC000013A, Nov 30–Dec 1); manual run Dec 1 filled 14/18 |
| "JARVIS lead QA" task 6:30 | PC Task Scheduler → `claude -p` | DEGRADED | Same dependency |
| Lead processing 5:47 / final review 7:54 | Claude cloud scheduled tasks (bound to one session) | VERIFIED firing (Nov 30, Dec 1) | Depends on that session and Claude usage |
| Weekly SOP audit, morning PR check | Claude cloud scheduled tasks (another session) | CONFIGURED | Listed; read-only |
| Legal-notice lead worker | PC Python | CONFIGURED | `leadgen/` |
| Twilio reminder | Claude scheduled task, Dec 15 | CONFIGURED | One-shot |
| Pulse + learning crons | `vercel.json` only | **DEGRADED: likely not running locally** | No local caller of `/api/cron/*` found (2026-12-02); verify on PC |

## Integrations
| Integration | Access | State | Notes |
|---|---|---|---|
| GitHub (git + REST) | DEV | VERIFIED 2026-12-02 | Push to development branch; Actions builds Observer on that branch |
| Claude Docs (master lead sheet) | DEV + PC Claude | VERIFIED 2026-12-02 | Reads/writes rev 183–191. Not reachable by RUNTIME employees |
| Gmail (send to Dwight / ntfy only; Annie = draft) | DEV | VERIFIED 2026-12-01 | Email guard hook enforces recipients |
| Google Sheets (Annie's sheet) | DEV; RUNTIME read-only via OAuth | CONFIGURED | Runtime read via `spreadsheets.readonly`; writing needs a new scope (founder consent) |
| Gmail drafts from JARVIS itself | RUNTIME | CONFIGURED | OAuth already includes `gmail.compose` (`lib/google-workspace.ts`): Annie's draft can be made without Claude |
| Google Calendar | DEV (connector); RUNTIME via Google OAuth | CONFIGURED | Code in `lib/google-workspace.ts`; not exercised |
| Google Drive | DEV | CONFIGURED | Not exercised |
| Zillow (MCP) | DEV | VERIFIED 2026-12-02 | Search + sold comps; cannot open active listings |
| Agent Reach | PC | VERIFIED 2026-12-01 | Read 14 Zillow listings into the sheet |
| Supabase (app credentials) | RUNTIME | VERIFIED 2026-12-01 | Launcher "Supabase reachable" |
| Supabase MCP | DEV | PROPOSED | Not connected to Claude Code |
| Obsidian vault bridge | RUNTIME | CONFIGURED | `lib/obsidian-*`; health not checked this week |
| Device bridge / Local Agent | RUNTIME ↔ PC | VERIFIED 2026-12-01 | Launcher "LOCAL AGENT / OBSERVER online" |
| ntfy | RUNTIME + DEV (email-to-ntfy) | CONFIGURED | Sent; delivery not independently confirmed |
| Twilio | RUNTIME | PROPOSED (setup pending) | Reminder Dec 15 |
| Plaid | RUNTIME | HISTORICAL/CONFIGURED | Finance currently imported from pasted data |
| Vercel AI Gateway (Observer chart vision) | RUNTIME | CONFIGURED | Active dependency despite "Vercel historical" |
| Vercel hosting | n/a | HISTORICAL | Do not use without founder direction |
| Tailscale (phone → PC) | FOUNDER | VERIFIED 2026-12-01 | Phone reconnected after both ends were turned on |
| Owner passcode | RUNTIME | VERIFIED (founder, 2026-12-02) | Set on the PC; phone asks for it |
| Observer chart vision fallback | RUNTIME | DEGRADED (2026-12-02) | State shows "Cloud vision unavailable"; check keys |
| Market data / broker / execution APIs | n/a | PROPOSED | Phases H–I only |

## Models
| Role | Default | State |
|---|---|---|
| Deep reasoning / agents | Anthropic (`JARVIS_CLAUDE_MODEL`) | VERIFIED configured (launcher "AI MODEL online"; not test-called) |
| GPT executive / standard / fast | OpenAI (`JARVIS_GPT_*`) | CONFIGURED |
| Chart vision | Vercel AI Gateway (`JARVIS_GATEWAY_VISION_MODEL`) | CONFIGURED |
| Local (Ollama) | via `OPENAI_BASE_URL` | CONFIGURED, optional |
| Voice (OpenAI realtime, ElevenLabs) | env keys | CONFIGURED; voice fixes parked |

## Skills, commands, hooks, agents (Claude Code)
| Name | State | Notes |
|---|---|---|
| `nightly-lead-run` | VERIFIED 2026-11-30 | Cloud lead runs |
| `fsbo-enrich` | VERIFIED 2026-12-01 | Fixed 2026-12-01 to find columns by header |
| `jarvis-screen-check` (`npm run ui-check`) | VERIFIED 2026-12-02 | 5 modes × desktop/iPhone |
| `/ship`, `/finance-update` | CONFIGURED | |
| `design-reviewer` agent | CONFIGURED | |
| email-guard hook | VERIFIED | Blocks non-Dwight recipients |
| typecheck hook | VERIFIED | Runs after edits |
| Code-review skill (built in) | VERIFIED 2026-12-02 | Used for the Stage 04 review |
