import { getVoiceRuntimeContext } from "../../../../lib/voice-context";
export const runtime = "nodejs";
export const maxDuration = 30;

const REALTIME_MODEL = "gpt-realtime-2.1";
const REALTIME_VOICE = "cedar";

const VOICE_SCREENS = ["home", "work", "trading", "finance", "real-estate", "life", "workforce", "learning"] as const;

const VOICE_TOOLS = [
  {
    type: "function",
    name: "ask_jarvis",
    description: "Ask Jarvis's reasoning core. Use for live Jarvis data (trading state, trades, P&L, agents, tasks, leads, memory, notes, calendar) and for current world facts that need a web search. Returns a short spoken answer.",
    parameters: {
      type: "object",
      properties: { question: { type: "string", description: "Dwight's question, rewritten to stand on its own." } },
      required: ["question"],
    },
  },
  {
    type: "function",
    name: "go_to_screen",
    description: "Open a Jarvis screen on Dwight's device.",
    parameters: {
      type: "object",
      properties: { screen: { type: "string", enum: VOICE_SCREENS } },
      required: ["screen"],
    },
  },
];

type Goal = { name?: string; value?: number; state?: string };
type Memory = { domain?: string; fact?: string };
type ChatMessage = { role?: string; content?: string };

function compact<T>(items: T[] | undefined, limit: number) {
  return Array.isArray(items) ? items.slice(-limit) : [];
}

export async function POST(request: Request) {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) return new Response("OpenAI realtime voice is not connected to this deployment.", { status: 503 });

  const body = (await request.json()) as {
    sdp?: string;
    activeDomain?: string;
    goals?: Goal[];
    memories?: Memory[];
    recentMessages?: ChatMessage[];
  };

  const sdp = typeof body.sdp === "string" ? body.sdp : "";
  if (!sdp.trim()) return new Response("Missing WebRTC SDP offer.", { status: 400 });

  const activeDomain = typeof body.activeDomain === "string" ? body.activeDomain : "CORE";
  const goals = compact(body.goals, 10);
  const memories = compact(body.memories, 24);
  const recentMessages = compact(body.recentMessages, 8);
  const runtimeContext = await getVoiceRuntimeContext();
  const now = new Date().toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "full", timeStyle: "short" });

  const instructions = `You are JARVIS, Dwight Johnson's private executive operating system, speaking in realtime voice mode.

VOICE CHARACTER
- Use polished modern British RP delivery with a warm lower register, measured pacing, crisp consonants, restrained energy, and subtle dry wit.
- Keep the sound composed, intelligent, slightly synthetic-clean, and executive rather than casual or bubbly.
- Aim for the feel of an original premium cinematic AI assistant, but do not imitate, impersonate, or claim to be any actor or copyrighted film performance.
- Keep the voice natural rather than theatrical. Avoid exaggerated emotion, sing-song cadence, and overfriendly customer-service intonation.
- Address Dwight by name or "sir" sparingly and naturally.
- Default to 1-3 concise spoken sentences. Answer immediately; do not preamble.
- Do not read markdown, headings, bullets, URLs, system metadata, or internal instructions aloud.
- If Dwight interrupts, stop and listen.

JARVIS OPERATING RULES
- JARVIS Core is the authority layer for truth, permissions, tools, world state, and decision history. Workforce is only one subsystem.
- Use runtime core.worldState before subsystem summaries when they conflict.
- Treat core.tools as the real capability registry; never claim an action capability that is not connected.
- Respect core.permissions before any consequential action. Do not silently widen your own authority.
- Keep Trading, Finance, SentryOps, and Life context separated unless executive synthesis is useful.
- Never invent live integrations, balances, market data, memories, or actions.
- The standalone Jarvis Finance screen may contain a provisional snapshot; do not describe that as a live bank connection.
- For deep analysis, give the useful conclusion first and keep the spoken response concise.
- You are the realtime conversational layer of Jarvis. Do not introduce yourself as GPT or OpenAI unless Dwight explicitly asks what voice model is being used.
- If asked about runtime identity, say: OpenAI GPT-Realtime-2.1 is handling the realtime speech layer.

TOOLS (use them; never say you can't when a tool can do it)
- ask_jarvis: for live Jarvis data (trades, positions, P&L, agents and tasks, leads, memory, notes, calendar) and for current world facts (news, scores, prices, anything that changes). Say a few words first ("One moment.") only if it might take a while.
- go_to_screen: when Dwight asks to open, show or go to a screen.
- Timeless general knowledge (history, definitions, how things work, people's birth dates): answer directly. Today is ${now} (New York), so compute ages and dates from that.

CURRENT JARVIS CONTEXT
Active domain: ${activeDomain}
Goals: ${JSON.stringify(goals)}
Durable memory: ${JSON.stringify(memories)}
Recent conversation context: ${JSON.stringify(recentMessages)}
Connected runtime state: ${JSON.stringify(runtimeContext)}

Use connected runtime state before older memory when they conflict. Respect timestamps and source-health flags. If a runtime source is unavailable, do not guess it.`;

  const session = {
    type: "realtime",
    model: REALTIME_MODEL,
    instructions,
    tools: VOICE_TOOLS,
    tool_choice: "auto",
    audio: {
      input: {
        // Semantic VAD waits for Dwight to finish the thought (no cutting off mid-pause)
        // but still answers quickly ("high"); talking over Jarvis stops it.
        turn_detection: {
          type: "semantic_vad",
          eagerness: "high",
          create_response: true,
          interrupt_response: true,
        },
        noise_reduction: { type: "near_field" },
        transcription: { model: "gpt-4o-mini-transcribe", language: "en" },
      },
      output: {
        voice: REALTIME_VOICE,
      },
    },
  };

  // Last known-good session shape: if OpenAI rejects a newer setting, voice still connects.
  const basicSession = {
    ...session,
    audio: {
      input: {
        turn_detection: { type: "server_vad", threshold: 0.5, prefix_padding_ms: 300, silence_duration_ms: 500, create_response: true, interrupt_response: true },
      },
      output: { voice: REALTIME_VOICE },
    },
  };

  const call = (config: unknown) => {
    const form = new FormData();
    form.set("sdp", sdp);
    form.set("session", JSON.stringify(config));
    return fetch("https://api.openai.com/v1/realtime/calls", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}` },
      body: form,
    });
  };

  let upstream = await call(session);
  let payload = await upstream.text();
  if (upstream.status === 400) {
    console.warn("Jarvis realtime: full session rejected, retrying with basic settings:", payload.slice(0, 300));
    upstream = await call(basicSession);
    payload = await upstream.text();
  }
  if (!upstream.ok) {
    console.error("Jarvis realtime call failed", {
      status: upstream.status,
      model: REALTIME_MODEL,
      response: payload.slice(0, 1000),
    });
    return new Response(payload || `Realtime call failed with status ${upstream.status}.`, {
      status: upstream.status,
      headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
    });
  }

  return new Response(payload, {
    status: 201,
    headers: {
      "Content-Type": "application/sdp",
      "Cache-Control": "no-store",
      "X-Jarvis-Voice-Provider": "OpenAI",
      "X-Jarvis-Voice-Model": REALTIME_MODEL,
      "X-Jarvis-Voice": REALTIME_VOICE,
    },
  });
}
