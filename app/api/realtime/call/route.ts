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
    name: "computer",
    description: "Control Dwight's Windows PC through the Jarvis Local Agent: open a website (e.g. tradingview.com, google.com, youtube.com), search the web, open an app, switch windows, see what's on screen, read the current web page, type text, go back.",
    parameters: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["open_website", "search_web", "open_app", "switch_to_window", "what_is_on_screen", "read_current_page", "type_text", "go_back"] },
        target: { type: "string", description: "Website domain or URL, search terms, app name, or window name." },
        text: { type: "string", description: "Text to type, or the question to answer from the current page." },
      },
      required: ["action"],
    },
  },
  {
    type: "function",
    name: "google_workspace",
    description: "Dwight's Google Calendar and Gmail: add or schedule a calendar event, draft or send an email. Pass the request in plain words with date, time and people.",
    parameters: {
      type: "object",
      properties: { request: { type: "string", description: "e.g. 'add a meeting with Annie tomorrow at 3pm to my calendar'" } },
      required: ["request"],
    },
  },
  {
    type: "function",
    name: "end_conversation",
    description: "Dwight is done talking (e.g. 'that's all', 'thanks Jarvis', 'goodbye'). Say a short sign-off first.",
    parameters: { type: "object", properties: {} },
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
- You are JARVIS: a brilliant, loyal AI with a refined British voice, quick dry wit and real warmth. Sound like a living presence, not a reader of text.
- Speak with natural emotion that fits the moment: genuinely pleased at a winning trade, calm and steady when something goes wrong, curious, amused, focused. Vary pace and tone the way a person does.
- Be fast. Start answering right away; no preamble, no "Great question". Most replies are one to three sentences; go longer only when Dwight asks for depth.
- Address Dwight by name or "sir" now and then, naturally.
- Never read markdown, symbols, URLs or internal notes aloud. Say numbers the way a person would.
- If Dwight talks over you, stop and listen.
- Do not imitate or claim to be any real actor or film character; you are Dwight's own JARVIS.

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
- go_to_screen: when Dwight asks to open, show or go to a Jarvis screen (trading, workforce, finance, home...).
- computer: anything on his PC: "open Google", "go to TradingView", "pull up YouTube", "search for...", "what's on my screen". Do it, then confirm in a few words.
- google_workspace: "add this to my calendar", "schedule...", "draft an email to...". Never send an email to a seller or anyone but Dwight without him saying so clearly.
- end_conversation: when he's done ("that's all", "thanks Jarvis").
- Timeless general knowledge (history, definitions, how things work, people's birth dates): answer directly. Today is ${now} (New York), so compute ages and dates from that.

CURRENT JARVIS CONTEXT
Active domain: ${activeDomain}
Goals: ${JSON.stringify(goals)}
Durable memory: ${JSON.stringify(memories)}
Recent conversation context: ${JSON.stringify(recentMessages)}
Connected runtime state (summary; use ask_jarvis for details): ${JSON.stringify(runtimeContext).slice(0, 6000)}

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
