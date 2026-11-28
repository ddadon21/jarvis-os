import { googleAccessToken } from "./google-workspace";
import { notify } from "./notify";
import { dueForAlert, joinLink, minutesUntil, platform, type CalendarItem } from "./meeting-rules";

/**
 * Meeting heads-up: checks Dwight's Google Calendar (primary) and pushes once per event
 * about 10 minutes before it starts, with the Zoom/Meet/Discord link. Runs every minute
 * from instrumentation.ts while Jarvis is running. Silent when Google isn't connected.
 */
export async function checkUpcomingMeetings(now = new Date()) {
  const auth = await googleAccessToken().catch(() => null);
  if (!auth) return { checked: false, alerted: 0 };
  const url = new URL("https://www.googleapis.com/calendar/v3/calendars/primary/events");
  url.searchParams.set("timeMin", new Date(now.getTime() - 5 * 60_000).toISOString());
  url.searchParams.set("timeMax", new Date(now.getTime() + 30 * 60_000).toISOString());
  url.searchParams.set("singleEvents", "true");
  url.searchParams.set("orderBy", "startTime");
  url.searchParams.set("maxResults", "20");
  const response = await fetch(url, { headers: { Authorization: `Bearer ${auth.token}` }, cache: "no-store" });
  if (!response.ok) return { checked: false, alerted: 0 };
  const body = (await response.json()) as {
    items?: Array<{ id?: string; summary?: string; status?: string; start?: { dateTime?: string }; hangoutLink?: string; location?: string; description?: string }>;
  };
  const events: CalendarItem[] = (body.items ?? []).flatMap((item) =>
    item.id ? [{ id: item.id, title: item.summary?.trim() || "Untitled event", start: item.start?.dateTime ?? null, status: item.status, hangoutLink: item.hangoutLink, location: item.location, description: item.description }] : []);

  let alerted = 0;
  for (const event of dueForAlert(events, now)) {
    const link = joinLink(event);
    const where = platform(link);
    const minutes = minutesUntil(event.start!, now);
    const when = minutes <= 0 ? "starting now" : `in ${minutes} minute${minutes === 1 ? "" : "s"}`;
    await notify({
      event: "meeting.soon",
      title: `${event.title} ${when}`,
      message: `${event.title} ${when}${where ? ` on ${where}` : ""}.${link ? `\nJoin: ${link}` : ""}`,
      spoken: `${event.title} starts ${when}.`,
      url: link ?? undefined,
      priority: "high",
      dedupeKey: `meeting.soon:${event.id}:${event.start}`,
      dedupeMs: 3 * 60 * 60_000,
    }, now);
    alerted += 1;
  }
  return { checked: true, alerted };
}
