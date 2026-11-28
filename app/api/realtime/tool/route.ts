import { anthropic } from "@ai-sdk/anthropic";
import { openai } from "@ai-sdk/openai";
import { generateText, stepCountIs, type ToolSet } from "ai";
import { JARVIS_MODELS } from "../../../../lib/jarvis-models";
import { jarvisChatTools } from "../../../../lib/jarvis-chat-tools";
import { getVoiceRuntimeContext } from "../../../../lib/voice-context";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * The voice's "brain": the realtime voice model calls ask_jarvis for anything that needs
 * live Jarvis data (trades, agents, leads, memory, notes) or fresh facts from the web.
 * Answers are written to be spoken: short, no markdown.
 */
const SYSTEM = [
  "You are JARVIS answering a question that Dwight asked out loud. Your answer will be read aloud.",
  "Answer in 1-4 short spoken sentences. No markdown, lists, URLs or symbols. Numbers as a person would say them.",
  "Use the tools for live Jarvis data (trading, trades, agents and tasks, memory, notes) and web search for current world facts.",
  "Never invent live data. If a source is unavailable, say so in one sentence.",
  "Trading is observation and analysis only. Never claim to place, change or close an order.",
].join("\n");

function brains(): Array<{ id: string; build: () => Parameters<typeof generateText>[0]["model"]; web: boolean }> {
  const list: Array<{ id: string; build: () => Parameters<typeof generateText>[0]["model"]; web: boolean }> = [];
  if (process.env.OPENAI_API_KEY && !process.env.OPENAI_BASE_URL) list.push({ id: JARVIS_MODELS.gptStandard, build: () => openai(JARVIS_MODELS.gptStandard), web: true });
  if (process.env.ANTHROPIC_API_KEY) list.push({ id: JARVIS_MODELS.claudeDeep, build: () => anthropic(JARVIS_MODELS.claudeDeep), web: false });
  return list;
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as { name?: string; question?: string };
  if (body.name !== "ask_jarvis") return Response.json({ error: "Unknown voice tool." }, { status: 400 });
  const question = typeof body.question === "string" ? body.question.trim().slice(0, 2000) : "";
  if (!question) return Response.json({ error: "Missing question." }, { status: 400 });

  const candidates = brains();
  if (!candidates.length) return Response.json({ answer: "My reasoning models are not connected right now, so I can't look that up." });

  const context = await getVoiceRuntimeContext().catch(() => null);
  const now = new Date().toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "full", timeStyle: "short" });
  const system = `${SYSTEM}\n\nNow: ${now} (New York).\nJarvis runtime snapshot: ${context ? JSON.stringify(context).slice(0, 12000) : "unavailable"}`;

  let lastError = "";
  for (const brain of candidates) {
    try {
      const tools: ToolSet = { ...jarvisChatTools(), ...(brain.web ? { web_search: openai.tools.webSearch({}) } : {}) };
      const result = await generateText({
        model: brain.build(),
        system,
        prompt: question,
        tools,
        stopWhen: stepCountIs(5),
        maxOutputTokens: 400,
        abortSignal: AbortSignal.timeout(40_000),
      });
      const answer = result.text.replace(/[*#`_>]/g, "").trim();
      if (answer) return Response.json({ answer, model: brain.id });
    } catch (error) {
      lastError = error instanceof Error ? error.message.slice(0, 200) : "failed";
      console.warn("[jarvis] voice brain failed:", brain.id, lastError);
    }
  }
  return Response.json({ answer: "I couldn't reach my reasoning models just now. Try again in a moment." , error: lastError });
}
