import { appendRuntimeEvent, createRuntimeEvent, getNotificationLog, setNotificationLog, type NotificationRecord } from "./jarvis-runtime";
import { sendGmailMessage } from "./google-workspace";

/**
 * JARVIS notification center: phone push (ntfy), email (Gmail), SMS and phone calls
 * (Twilio). Every event goes through one router with per-event channels, quiet hours
 * for calls, duplicate suppression, and a saved log. Messages only ever go to Dwight;
 * nothing here contacts sellers. Configure in .env.local (see .env.example).
 */

import { DEDUPE_MS, LOG_KEEP, env, inQuietHours, routeFor, xmlEscape, type ChannelOutcome, type NotifyChannel, type NotifyInput } from "./notify-rules";

export type { ChannelOutcome, NotifyChannel, NotifyEvent, NotifyInput } from "./notify-rules";
export { inQuietHours, routeFor } from "./notify-rules";

export function notifyConfig() {
  return {
    push: Boolean(env("NTFY_TOPIC")),
    email: Boolean(env("DWIGHT_EMAIL")),
    sms: Boolean(env("TWILIO_ACCOUNT_SID") && env("TWILIO_AUTH_TOKEN") && env("TWILIO_FROM_NUMBER") && env("DWIGHT_PHONE")),
    call: Boolean(env("TWILIO_ACCOUNT_SID") && env("TWILIO_AUTH_TOKEN") && env("TWILIO_FROM_NUMBER") && env("DWIGHT_PHONE")),
  } satisfies Record<NotifyChannel, boolean>;
}

async function sendPush(input: NotifyInput): Promise<ChannelOutcome> {
  const topic = env("NTFY_TOPIC");
  if (!topic) return { channel: "push", ok: false, detail: "NTFY_TOPIC not set" };
  const server = (env("NTFY_SERVER") ?? "https://ntfy.sh").replace(/\/+$/, "");
  const headers: Record<string, string> = {
    Title: input.title.replace(/[^\x20-\x7E]/g, " ").slice(0, 120),
    Priority: input.priority ?? "default",
    Tags: input.event.replace(/\./g, "_"),
  };
  if (input.url) headers.Click = input.url;
  const token = env("NTFY_TOKEN");
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(`${server}/${encodeURIComponent(topic)}`, { method: "POST", headers, body: input.message.slice(0, 3800) });
  return { channel: "push", ok: response.ok, detail: response.ok ? "sent" : `ntfy HTTP ${response.status}` };
}

async function sendEmail(input: NotifyInput): Promise<ChannelOutcome> {
  const to = env("DWIGHT_EMAIL");
  if (!to) return { channel: "email", ok: false, detail: "DWIGHT_EMAIL not set" };
  await sendGmailMessage({ to, subject: `JARVIS: ${input.title}`, body: `${input.message}${input.url ? `\n\n${input.url}` : ""}` });
  return { channel: "email", ok: true, detail: "sent" };
}

async function twilio(path: string, form: Record<string, string>) {
  const sid = env("TWILIO_ACCOUNT_SID")!;
  const auth = Buffer.from(`${sid}:${env("TWILIO_AUTH_TOKEN")}`).toString("base64");
  const base = (env("TWILIO_API_BASE") ?? "https://api.twilio.com").replace(/\/+$/, "");
  const response = await fetch(`${base}/2010-04-01/Accounts/${sid}/${path}`, {
    method: "POST",
    headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(form).toString(),
  });
  const body = await response.json().catch(() => ({})) as { message?: string; sid?: string };
  return { ok: response.ok, detail: response.ok ? `sent (${body.sid ?? "ok"})` : `Twilio HTTP ${response.status}: ${body.message ?? "error"}` };
}

async function sendSms(input: NotifyInput, to = env("DWIGHT_PHONE")): Promise<ChannelOutcome> {
  if (!notifyConfig().sms || !to) return { channel: "sms", ok: false, detail: "Twilio or DWIGHT_PHONE not set" };
  const text = `JARVIS: ${input.spoken ?? `${input.title}. ${input.message}`}`.slice(0, 640);
  return { channel: "sms", ...(await twilio("Messages.json", { To: to, From: env("TWILIO_FROM_NUMBER")!, Body: text })) };
}

async function sendCall(input: NotifyInput): Promise<ChannelOutcome> {
  if (!notifyConfig().call) return { channel: "call", ok: false, detail: "Twilio or DWIGHT_PHONE not set" };
  const voice = env("JARVIS_CALL_VOICE") ?? "Polly.Matthew";
  const said = xmlEscape(`This is Jarvis. ${input.spoken ?? `${input.title}. ${input.message}`}`.slice(0, 900));
  const twiml = `<Response><Say voice="${xmlEscape(voice)}">${said}</Say><Pause length="1"/><Say voice="${xmlEscape(voice)}">${said}</Say></Response>`;
  return { channel: "call", ...(await twilio("Calls.json", { To: env("DWIGHT_PHONE")!, From: env("TWILIO_FROM_NUMBER")!, Twiml: twiml })) };
}

export async function notify(input: NotifyInput, now = new Date()): Promise<NotificationRecord> {
  const at = now.toISOString();
  const log = await getNotificationLog();
  const key = input.dedupeKey ?? `${input.event}:${input.title}`;
  const recent = log.find((item) => item.key === key && now.getTime() - Date.parse(item.at) < (input.dedupeMs ?? DEDUPE_MS));
  if (recent && input.event !== "test") {
    return { ...recent, outcomes: [{ channel: "push", ok: true, detail: "duplicate suppressed" }] };
  }

  const wanted = input.channels ?? routeFor(input.event);
  if (!wanted.length) {
    // Muted by routing (e.g. routine approvals): nothing sent, nothing logged.
    return { id: crypto.randomUUID(), key, at, event: input.event, title: input.title, message: input.message.slice(0, 600), outcomes: [] };
  }
  const quiet = inQuietHours(now);
  // Calls become pushes in quiet hours; any channel that isn't set up yet (e.g. no Twilio) falls back to push.
  const ready = notifyConfig();
  const channels = [...new Set(wanted.map((channel) => ((channel === "call" && quiet) || !ready[channel] ? "push" : channel)))] as NotifyChannel[];
  const fellBack = wanted.filter((channel) => channel !== "push" && !ready[channel] && !(channel === "call" && quiet));
  const senders: Record<NotifyChannel, (input: NotifyInput) => Promise<ChannelOutcome>> = { push: sendPush, email: sendEmail, sms: sendSms, call: sendCall };
  const outcomes = await Promise.all(channels.map((channel) =>
    senders[channel](input).catch((error): ChannelOutcome => ({ channel, ok: false, detail: error instanceof Error ? error.message.slice(0, 200) : "failed" }))));
  // A text or call that Twilio refuses (e.g. trial account, no number yet) still reaches Dwight as a push.
  const failedPhone = outcomes.filter((item) => (item.channel === "sms" || item.channel === "call") && !item.ok);
  if (failedPhone.length && !channels.includes("push") && ready.push) {
    outcomes.push(await sendPush(input).catch((error): ChannelOutcome => ({ channel: "push", ok: false, detail: error instanceof Error ? error.message.slice(0, 200) : "failed" })));
    outcomes.push({ channel: failedPhone[0].channel, ok: true, detail: "Twilio refused it: sent as push instead" });
  }
  if (quiet && wanted.includes("call")) outcomes.push({ channel: "call", ok: true, detail: "quiet hours: sent as push instead" });
  for (const channel of fellBack) outcomes.push({ channel, ok: true, detail: "not set up yet: sent as push instead" });

  const record: NotificationRecord = { id: crypto.randomUUID(), key, at, event: input.event, title: input.title, message: input.message.slice(0, 600), outcomes };
  await setNotificationLog([record, ...log].slice(0, LOG_KEEP));
  await appendRuntimeEvent(createRuntimeEvent({
    type: "notification.sent",
    domain: "CORE",
    source: "jarvis.notify",
    importance: input.priority === "urgent" || input.priority === "high" ? "IMPORTANT" : "NORMAL",
    summary: `${input.title} → ${outcomes.map((item) => `${item.channel} ${item.ok ? "ok" : "failed"}`).join(", ") || "no channel configured"}`,
  })).catch(() => undefined);
  return record;
}

/** Fire-and-forget for hooks inside request paths: never throws, never blocks the caller long. */
export function notifySoon(input: NotifyInput) {
  void notify(input).catch((error) => console.warn("[jarvis] notify failed:", error instanceof Error ? error.message : error));
}
