/**
 * Pure notification rules (no IO): which channels an event uses, quiet hours for
 * calls, and escaping for spoken text. Shared by lib/notify.ts and the tests.
 */

export type NotifyChannel = "push" | "email" | "sms" | "call";
export type NotifyEvent =
  | "trade.closed"
  | "trade.breakeven_hint"
  | "leads.ready"
  | "annie.replied"
  | "approval.needed"
  | "agent.failed"
  | "system.incident"
  | "meeting.soon"
  | "test";

export type NotifyInput = {
  event: NotifyEvent;
  title: string;
  message: string;
  /** Shorter wording for a phone call or SMS; defaults to title + message. */
  spoken?: string;
  /** Same key within the dedupe window is sent once. */
  dedupeKey?: string;
  /** Override the dedupe window (ms), e.g. an ongoing incident only re-alerts every few hours. */
  dedupeMs?: number;
  url?: string;
  priority?: "low" | "default" | "high" | "urgent";
  /** Force these channels instead of the event's routing (used by the test). */
  channels?: NotifyChannel[];
};

export type ChannelOutcome = { channel: NotifyChannel; ok: boolean; detail: string };

// Dwight (Nov 28): only trades, leads, meetings, Ms. Annie, or something broken.
// Routine approvals and single task failures stay silent (failures roll up into system.incident).
const DEFAULT_ROUTES: Record<NotifyEvent, NotifyChannel[]> = {
  "trade.closed": ["push", "call"],
  "trade.breakeven_hint": ["push"],
  "leads.ready": ["push"],
  "annie.replied": ["push", "sms"],
  "meeting.soon": ["push"],
  "system.incident": ["push"],
  "approval.needed": [],
  "agent.failed": [],
  test: ["push", "email", "sms", "call"],
};
export const INCIDENT_REPEAT_MS = 6 * 60 * 60_000;
export const DEDUPE_MS = 10 * 60_000;
export const LOG_KEEP = 200;

export function env(name: string) {
  const value = process.env[name];
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

/** Channels for an event: JARVIS_NOTIFY_TRADE_CLOSED="push,call" overrides the default. */
export function routeFor(event: NotifyEvent): NotifyChannel[] {
  const override = env(`JARVIS_NOTIFY_${event.replace(/\./g, "_").toUpperCase()}`);
  if (override && /^(off|none)$/i.test(override)) return [];
  const list = override ? override.split(",").map((item) => item.trim().toLowerCase()) : DEFAULT_ROUTES[event];
  return list.filter((item): item is NotifyChannel => ["push", "email", "sms", "call"].includes(item));
}

/** Quiet hours for calls (local clock, default "0-6" = midnight to 6 AM): calls become pushes during them. */
export function inQuietHours(now = new Date(), spec = env("JARVIS_CALL_QUIET_HOURS") ?? "0-6", timeZone = env("JARVIS_TIME_ZONE") ?? "America/New_York") {
  const match = /^(\d{1,2})-(\d{1,2})$/.exec(spec);
  if (!match) return false;
  const start = Number(match[1]);
  const end = Number(match[2]);
  const hour = Number(new Intl.DateTimeFormat("en-US", { hour: "numeric", hourCycle: "h23", timeZone }).format(now));
  return start <= end ? hour >= start && hour < end : hour >= start || hour < end;
}

export function xmlEscape(text: string) {
  return text.replace(/[<>&'"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" })[c]!);
}

