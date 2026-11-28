import { anthropic } from "@ai-sdk/anthropic";
import { openai } from "@ai-sdk/openai";
import type { LanguageModel } from "ai";

/**
 * One place for model choices. Override any of them with environment variables
 * instead of editing code in several routes.
 */
export const JARVIS_MODELS = {
  claudeDeep: process.env.JARVIS_CLAUDE_MODEL || "claude-opus-5-5",
  gptStandard: process.env.JARVIS_GPT_MODEL || "gpt-5.6-sol",
  gptExecutive: process.env.JARVIS_GPT_EXECUTIVE_MODEL || "gpt-6-astra",
  gptFast: process.env.JARVIS_GPT_FAST_MODEL || "gpt-5.6-luna",
  agent: process.env.JARVIS_AGENT_MODEL || "",
  /** Vercel AI Gateway model for screen/chart vision, with gateway fallbacks below. */
  gatewayVision: process.env.JARVIS_GATEWAY_VISION_MODEL || "google/gemini-3.6-flash",
} as const;

export type AgentModelChoice = { model: LanguageModel; provider: "Anthropic" | "OpenAI" | "Local"; id: string };

/**
 * Model for workforce agents: a local OpenAI-compatible server (e.g. Ollama) when
 * OPENAI_BASE_URL is set, else explicit override, else Claude, else GPT.
 *
 * Free local example (.env.local):
 *   OPENAI_BASE_URL=http://localhost:11434/v1
 *   OPENAI_API_KEY=ollama
 *   JARVIS_AGENT_MODEL=qwen3:14b
 */
export function agentModel(): AgentModelChoice | null {
  const explicit = JARVIS_MODELS.agent;
  if (process.env.OPENAI_BASE_URL && explicit) {
    // Local servers speak the Chat Completions format, not OpenAI's newer Responses API.
    return { model: openai.chat(explicit), provider: "Local", id: explicit };
  }
  if (explicit) {
    if (explicit.startsWith("claude") && process.env.ANTHROPIC_API_KEY) return { model: anthropic(explicit), provider: "Anthropic", id: explicit };
    if (process.env.OPENAI_API_KEY) return { model: openai(explicit), provider: "OpenAI", id: explicit };
  }
  if (process.env.ANTHROPIC_API_KEY) return { model: anthropic(JARVIS_MODELS.claudeDeep), provider: "Anthropic", id: JARVIS_MODELS.claudeDeep };
  if (process.env.OPENAI_API_KEY) return { model: openai(JARVIS_MODELS.gptStandard), provider: "OpenAI", id: JARVIS_MODELS.gptStandard };
  return null;
}

/**
 * The agent model plus a fallback from the other provider when both keys exist,
 * so a billing, auth or outage error at one provider does not stop the workforce.
 */
export function agentModels(): AgentModelChoice[] {
  const primary = agentModel();
  if (!primary) return [];
  const chain = [primary];
  if (primary.provider === "Anthropic" && process.env.OPENAI_API_KEY) {
    chain.push({ model: openai(JARVIS_MODELS.gptStandard), provider: "OpenAI", id: JARVIS_MODELS.gptStandard });
  } else if (primary.provider === "OpenAI" && process.env.ANTHROPIC_API_KEY) {
    chain.push({ model: anthropic(JARVIS_MODELS.claudeDeep), provider: "Anthropic", id: JARVIS_MODELS.claudeDeep });
  }
  return chain;
}
