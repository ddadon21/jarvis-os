import { generateText, stepCountIs, tool, type ToolSet } from "ai";
import { anthropic } from "@ai-sdk/anthropic";
import { z } from "zod";
import { agentModels } from "./jarvis-models";
import { AGENT_IDS, getRecentEvents, type AgentId, type AgentState, type AgentTask } from "./jarvis-runtime";
import { getTradingState } from "./trading-runtime";
import { listStoredTrades } from "./trading-store";
import { tradeStats } from "./trading-analytics";
import { getOrSeedFinanceState, financeDirective } from "./finance-live";
import { barCoverage, listModelRuns } from "./learning/store.ts";
import { runArrowBacktests, sanitizeParams, sanitizeScoring } from "./learning/arrow-backtest-service.ts";
import { infrastructureCheck, integrationsCheck, securityCheck } from "./workforce-checks";
import { enqueueApprovedDesktopCommandForPresentDevice, getLocalAgentPresence } from "./trading-device-link";
import { recordApproval } from "./approvals";
import { getLeadStore } from "./jarvis-runtime";
import { trackWorkforceExecution } from "./workforce-execution";

/**
 * Tool-using workforce agents. Each agent sees only the tools its permission
 * ceiling allows; results are grounded in tool output and the transcript of
 * tool calls is kept as evidence.
 */

export type AgentRunResult = {
  ok: boolean;
  result: string;
  evidence: string[];
  followups: Array<{ title: string; assignedTo: string; rationale: string; expectedOutput: string; definitionOfDone: string }>;
  toolCalls: number;
  model: string | null;
};

const ROLE: Record<AgentId, string> = {
  TRADING_OBSERVER: "You are the Trading Observer agent. Your main job is watching Dwight trade live, with or without arrows: he trades discretionarily from bank-level zones on NQ/MNQ and YM/MYM (30m, 2h, 3h, 4h), and the Observer journal (no broker API) is the record of what he actually did. Learn his real entries, exits, timing, R, excursions, give-back and rule adherence on their own terms. Separately, use the arrow as a lens: run_arrow_backtest shows which arrows he took versus skipped, how each group performed, and which of his trades had no arrow at all; those gaps are what the indicator should learn to catch or filter. To improve the arrow, test any idea against the unchanged baseline with run_arrow_backtest. A change is only worth proposing when it raises the day win rate (one of the first 2 arrows reaches the opposite bank level in the NY session) on most markets without wiping out arrow days, and it must be proposed as a new versioned Pine file, never an edit to the baseline. Journal notes are sparse, so never invent his reasoning; say what the evidence shows. You never place or suggest live orders.",
  DEAL_FINDER: "You are the Lead Generator for Dwight's real estate work: you find and organize seller leads for Ms. Annie, a licensed Gwinnett, GA agent; Dwight is not licensed and never contacts sellers, Annie does. Sources: Gwinnett legal notices (probate 'Notice to Debtors and Creditors', foreclosure 'Notice of Sale Under Power', tax sale), FSBO and long-held rentals. Facts only: never guess from phone area codes, never invent owners, prices, comps or contacts; say what is missing. A lead needs 3+ stacked signals (owned 10+ years, absentee owner, out-of-state mailing address, probate, tax delinquent, code violations, expired/withdrawn MLS listing, rental sitting 60+ days). Reject large rental operators/LLCs tied to them, agent-listed properties and purchases under 2 years old. Notes are short and end with 'Possible angle: ...' (never the word 'pitch'). Contacting anyone requires Dwight's approval.",
  SUPERVISOR: "You are the Supervisor. You keep the Trading Observer and Lead Generator in check: verify their claims against evidence and the check tools, flag stale or unsupported results, and decide the single most useful next step. Report only what the evidence proves.",
};

function compact(value: unknown, max = 6000) {
  const text = JSON.stringify(value);
  return text.length > max ? text.slice(0, max) + "…(truncated)" : text;
}

function buildTools(agent: AgentState, task: AgentTask, state: { evidence: string[]; followups: AgentRunResult["followups"] }): ToolSet {
  const tools: ToolSet = {
    get_recent_events: tool({
      description: "Recent JARVIS runtime events (handoffs, trading, research, workforce). Optional domain filter.",
      inputSchema: z.object({ domain: z.enum(["TRADING", "FINANCE", "SENTRYOPS", "LIFE", "CORE"]).optional(), limit: z.number().int().min(1).max(40).optional() }),
      execute: async ({ domain, limit }) => {
        const events = (await getRecentEvents()).filter((e) => !domain || e.domain === domain).slice(0, limit ?? 15);
        return compact(events.map((e) => ({ at: e.occurredAt, type: e.type, summary: e.summary })));
      },
    }),
    record_finding: tool({
      description: "Record one concrete finding with its supporting evidence. Use this for every conclusion you want kept.",
      inputSchema: z.object({ finding: z.string().min(5).max(600), evidence: z.array(z.string().max(300)).max(6) }),
      execute: async ({ finding, evidence }) => {
        state.evidence.push(`finding:${finding}`, ...evidence.map((item) => `source:${item}`));
        return "recorded";
      },
    }),
    propose_task: tool({
      description: "Hand a follow-up task to an agent (another agent or yourself). It becomes real work for that agent and goes through governance (routine internal work runs automatically; external, financial or permission changes wait for Dwight). Say exactly what you need back.",
      inputSchema: z.object({
        title: z.string().min(8).max(200).describe("WHAT: the concrete task, phrased as an instruction."),
        assignedTo: z.enum(AGENT_IDS).describe("TO: the agent who should do it."),
        rationale: z.string().min(8).max(400).describe("WHY: what you found that makes this necessary."),
        expectedOutput: z.string().min(8).max(300).describe("EXPECTED OUTPUT: what the receiving agent must hand back."),
        definitionOfDone: z.string().min(8).max(300).describe("DEFINITION OF DONE: how anyone can check the task is finished."),
      }),
      execute: async (input) => {
        if (state.followups.length >= 3) return "limit reached: at most 3 follow-ups per task";
        state.followups.push(input);
        return "queued for governance review";
      },
    }),
  };

  const domain = agent.domain;
  if (domain === "TRADING" || agent.id === "SUPERVISOR") {
    tools.get_trading_state = tool({
      description: "Live Trading Observer state: current position or order, today's trades, guardrails.",
      inputSchema: z.object({}),
      execute: async () => {
        const s = await getTradingState();
        return compact({ account: { connection: s.account.connection, propFirm: s.account.propFirm }, observer: s.observer, today: s.today, guardrails: s.guardrails });
      },
    });
    tools.get_trade_statistics = tool({
      description: "Statistics over Dwight's journaled trades: win rate, R multiples, best/worst excursion, give-back rate, prep time, by side and by New York hour.",
      inputSchema: z.object({ sinceDays: z.number().int().min(1).max(730).optional() }),
      execute: async ({ sinceDays }) => {
        const since = sinceDays ? new Date(Date.now() - sinceDays * 86_400_000).toISOString() : undefined;
        const trades = await listStoredTrades({ since, limit: 5000 });
        if (!trades) return "Durable trade storage is not configured.";
        return compact(tradeStats(trades as never));
      },
    });
    tools.get_learning_status = tool({
      description: "DEVIANT learning pipeline status: stored market bars per symbol family and the latest model runs with test metrics versus DEVIANT v1 and Dwight.",
      inputSchema: z.object({}),
      execute: async () => {
        const [coverage, runs] = await Promise.all([barCoverage(), listModelRuns(5)]);
        return compact({
          coverage,
          runs: runs.map((r) => ({ id: r.id, status: r.status, outcome: r.report.status, message: r.report.message, test: r.report.metrics.test?.combined, baseline: r.report.metrics.baselineTest?.combined, dwight: r.report.metrics.dwightTest?.combined, rules: r.report.rules })),
        });
      },
    });
  }
  if (agent.id === "TRADING_OBSERVER" || agent.id === "SUPERVISOR") {
    tools.run_arrow_backtest = tool({
      description: "Backtest Dwight's DEVIANT arrow indicator on NQ and YM at 30m/2h/3h/4h. Scoring is Dwight's rule: an arrow wins when price reaches the opposite bank level before the arrow-candle stop within the New York session; a day is won when one of its first 2 arrows wins. Always runs the unchanged baseline too, so pass only the inputs you want to change (e.g. {minCandleBody: 15, wickZone: 60}) and compare. Never edits the indicator.",
      inputSchema: z.object({
        families: z.array(z.enum(["NQ", "YM"])).optional(),
        timeframes: z.array(z.union([z.literal(30), z.literal(120), z.literal(180), z.literal(240)])).optional(),
        days: z.number().int().min(5).max(1460).optional(),
        changes: z.record(z.string(), z.number()).optional().describe("Indicator inputs to change: cciLength, cciSmooth, cciThreshold, hmaPeriod, hmaSpeed, hmaLookback, atrPeriod, atrMult, minCandleBody, maxArrowsPerDay, sessionStart, sessionEnd, levelStep, wickZone"),
        scoring: z.object({ stop: z.enum(["ARROW_WICK", "LEVEL_ZONE"]).optional(), targetLevels: z.number().int().min(1).max(4).optional() }).optional(),
        label: z.string().max(60).optional(),
      }),
      execute: async ({ families, timeframes, days, changes, scoring, label }) => {
        const common = { families, timeframes, days, scoring: sanitizeScoring(scoring), maxArrowsReturned: 0 };
        const baseline = await runArrowBacktests({ ...common, label: "DEVIANT v1 baseline" });
        if (!baseline.ok) return baseline.error ?? "Backtest unavailable.";
        const params = sanitizeParams(changes);
        const candidate = Object.keys(params).length ? await runArrowBacktests({ ...common, params, label: label ?? "candidate" }) : null;
        const rows = baseline.runs.map((run, i) => ({
          market: `${run.family} ${run.timeframeMinutes}m`,
          source: run.source,
          note: run.message,
          baseline: run.result?.summary ?? null,
          candidate: candidate?.runs[i]?.result?.summary ?? null,
          dwightVsArrow: run.result?.dwight ? { ...run.result.dwight, tradesWithoutArrow: run.result.dwight.tradesWithoutArrow.slice(0, 10), tradesWithoutArrowCount: run.result.dwight.tradesWithoutArrow.length } : null,
        }));
        state.evidence.push(`backtest:${label ?? "baseline"}:${JSON.stringify(params)}`);
        return compact({ changes: params, rows }, 9000);
      },
    });
  }
  if (agent.id === "SUPERVISOR") {
    tools.get_finance_state = tool({
      description: "Current finance runtime: mode (direct vs snapshot), liquidity, debt, stage and directive.",
      inputSchema: z.object({}),
      execute: async () => {
        const f = await getOrSeedFinanceState();
        return compact({ mode: f.mode, asOf: f.asOf, metrics: f.metrics, stage: f.currentStage, directive: financeDirective(f) });
      },
    });
  }
  if (domain === "CORE") {
    // The raw "check:" measurements are kept as evidence so the Supervisor can re-run
    // the same checks afterwards and verify the agent's claim independently.
    const measured = <T extends { evidence: string[] }>(result: T) => {
      state.evidence.push(...result.evidence);
      return compact(result);
    };
    tools.run_infrastructure_check = tool({ description: "Measure runtime cache and durable storage health.", inputSchema: z.object({}), execute: async () => measured(await infrastructureCheck()) });
    tools.run_security_check = tool({ description: "Check owner login, cron auth and credential configuration (never returns secret values).", inputSchema: z.object({}), execute: async () => measured(securityCheck()) });
    tools.run_integrations_check = tool({ description: "Check Local Agent presence/version and market data freshness.", inputSchema: z.object({}), execute: async () => measured(await integrationsCheck()) });
  }
  if (agent.id === "DEAL_FINDER" || agent.id === "SUPERVISOR") {
    tools.get_leads = tool({
      description: "Seller leads the Lead Generator has imported from legal notices (facts only, newest first). Optional filter by lead type text, e.g. 'Probate' or 'foreclosure'.",
      inputSchema: z.object({ leadType: z.string().max(40).optional(), limit: z.number().int().min(1).max(100).optional() }),
      execute: async ({ leadType, limit }) => {
        const store = await getLeadStore();
        const leads = store.leads
          .filter((lead) => !leadType || lead.leadType.toLowerCase().includes(leadType.toLowerCase()))
          .slice(0, limit ?? 25);
        return compact({ updatedAt: store.updatedAt, total: store.leads.length, shown: leads.length, leads });
      },
    });
  }
  if (agent.id === "DEAL_FINDER" && process.env.ANTHROPIC_API_KEY) {
    tools.web_search = anthropic.tools.webSearch_20250305({ maxUses: 5 }) as unknown as ToolSet[string];
  }
  if (agent.id === "TRADING_OBSERVER" && task.governance?.action === "USER_AUTHORIZED") {
    tools.dispatch_coding_run = tool({
      description: "Ask the Local Agent on Dwight's PC to run Claude Code on the jarvis-os repository with this precise engineering prompt. Edits stay local for Dwight to review; nothing is pushed.",
      inputSchema: z.object({ prompt: z.string().min(40).max(8000) }),
      execute: async ({ prompt }) => {
        const presence = await getLocalAgentPresence();
        if (!presence?.online) return "Local Agent is offline; cannot dispatch.";
        if (!presence.claudeCli) return "Claude Code CLI is not installed on the PC.";
        const command = await enqueueApprovedDesktopCommandForPresentDevice({ action: "RUN_CODING_AGENT", target: "CLAUDE", text: prompt });
        if (!command) return "No paired Local Agent found.";
        await recordApproval({ subjectType: "DESKTOP_ACTION", subjectId: command.id, decision: "APPROVED", decidedBy: "workforce:dwight-authorized-task:" + task.id, reason: "RUN_CODING_AGENT from Trading Observer" });
        state.evidence.push(`dispatch:RUN_CODING_AGENT:${command.id}`);
        return `Dispatched coding run ${command.id}. Result will arrive in the Local Agent command results.`;
      },
    });
  }
  return tools;
}

export async function runAgentTask(agent: AgentState, task: AgentTask, context: string): Promise<AgentRunResult> {
  const chain = agentModels();
  if (!chain.length) {
    return { ok: false, result: "No model provider is configured (ANTHROPIC_API_KEY or OPENAI_API_KEY).", evidence: [], followups: [], toolCalls: 0, model: null };
  }
  const system = [
    ROLE[agent.id] ?? `You are the ${agent.id} agent inside JARVIS.`,
    "Work only from tool results. If the data does not support a conclusion, say so plainly.",
    "Use record_finding for each conclusion worth keeping. Keep the final answer under 180 words: what you found, what it means, and the next step.",
    "Hard limits: no live trades, no money movement, no external messages, no secrets.",
    `Permission ceiling: ${agent.permissionCeiling}. Task definition of done: ${task.definitionOfDone ?? "n/a"}`,
  ].join("\n");
  const failures: string[] = [];
  for (const [index, choice] of chain.entries()) {
    const state = { evidence: [] as string[], followups: [] as AgentRunResult["followups"] };
    const tools = buildTools(agent, task, state);
    try {
      const result = await trackWorkforceExecution(task, () => generateText({
        model: choice.model,
        system,
        prompt: `TASK: ${task.title}\nPRIORITY: ${task.priority}\nCONTEXT:\n${context}`,
        tools,
        stopWhen: stepCountIs(8),
        maxOutputTokens: 1500,
        maxRetries: 1,
        abortSignal: AbortSignal.timeout(90_000),
      }));
      const calls = result.steps.flatMap((step) => step.toolCalls.map((call) => call.toolName));
      const evidence = [
        ...failures.map((reason) => `model-fallback:${reason}`),
        ...calls.map((name) => `tool:${name}`),
        ...state.evidence,
      ].slice(0, 40);
      return {
        ok: Boolean(result.text.trim()),
        result: result.text.trim().slice(0, 2000) || "Agent finished without a written result.",
        evidence,
        followups: state.followups,
        toolCalls: calls.length,
        model: choice.id,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : "unknown error";
      failures.push(`${choice.provider}: ${message.slice(0, 160)}`);
      // Only switch providers when this attempt changed nothing (no findings, handoffs or
      // dispatched work); a provider error on the first call is always in that case.
      const untouched = state.evidence.length === 0 && state.followups.length === 0;
      if (!untouched || index === chain.length - 1) {
        return { ok: false, result: "Agent run failed: " + failures.join(" | then "), evidence: failures.map((reason) => `model-fallback:${reason}`), followups: [], toolCalls: 0, model: choice.id };
      }
    }
  }
  return { ok: false, result: "Agent run failed: no model answered.", evidence: [], followups: [], toolCalls: 0, model: null };
}
