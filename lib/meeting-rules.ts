/**
 * Pure meeting-alert rules (tested): which calendar events deserve a heads-up now,
 * and the join link hidden in an event (Zoom, Google Meet, Discord, Teams, Webex...).
 */
export type CalendarItem = {
  id: string;
  title: string;
  start: string | null; // dateTime only; all-day events have none and never alert
  status?: string;
  hangoutLink?: string | null;
  location?: string | null;
  description?: string | null;
};

const LINK = /https?:\/\/[^\s<>"')]+/gi;
const PREFERRED = /(zoom\.us|meet\.google\.com|discord\.(?:gg|com)|teams\.microsoft\.com|teams\.live\.com|webex\.com|whereby\.com|gotomeet|calendly\.com)/i;

export function joinLink(event: Pick<CalendarItem, "hangoutLink" | "location" | "description">): string | null {
  const text = `${event.location ?? ""} ${event.description ?? ""}`;
  const links = (text.match(LINK) ?? []).map((link) => link.replace(/[.,;]+$/, ""));
  return links.find((link) => PREFERRED.test(link)) ?? event.hangoutLink ?? links[0] ?? null;
}

export function platform(link: string | null) {
  if (!link) return null;
  if (/zoom\.us/i.test(link)) return "Zoom";
  if (/meet\.google\.com/i.test(link)) return "Google Meet";
  if (/discord/i.test(link)) return "Discord";
  if (/teams\./i.test(link)) return "Teams";
  if (/webex/i.test(link)) return "Webex";
  return null;
}

/** Events starting within `leadMinutes` (and not more than 2 minutes ago), not cancelled. */
export function dueForAlert(events: CalendarItem[], now: Date, leadMinutes = 10) {
  return events.filter((event) => {
    if (!event.start || event.status === "cancelled") return false;
    const minutes = (Date.parse(event.start) - now.getTime()) / 60_000;
    return minutes <= leadMinutes && minutes > -2;
  });
}

export function minutesUntil(start: string, now: Date) {
  return Math.max(0, Math.round((Date.parse(start) - now.getTime()) / 60_000));
}
