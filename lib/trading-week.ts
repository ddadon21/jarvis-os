/**
 * The THIS WEEK row on the trading overview: Monday to Friday, New York time.
 *
 * A day Dwight entered in the trading calendar uses that number (it is his own record for
 * the day). A day without a calendar entry uses the realized P&L of trades JARVIS observed
 * closing that day. Days with neither stay empty ("—"), never zero-filled.
 */

export type WeekTrade = { status: string; closedAt: string | null; realizedPnl: number | null };
export type WeekDay = { label: string; key: string; pnl: number | null; isToday: boolean; source: "CALENDAR" | "OBSERVED" | null };

/** YYYY-MM-DD of an instant in New York. */
export function nyDateKey(at: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(at);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

function addDays(key: string, days: number): string {
  const [y, m, d] = key.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d + days));
  return date.toISOString().slice(0, 10);
}

/** Monday..Friday of the New York week containing `now`. */
export function weekByDay(trades: WeekTrade[], calendarPnl: Record<string, number> | null = null, now = new Date()) {
  const today = nyDateKey(now);
  const [y, m, d] = today.split("-").map(Number);
  const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 = Sunday
  const monday = addDays(today, -((weekday + 6) % 7));
  const days: WeekDay[] = ["MON", "TUE", "WED", "THU", "FRI"].map((label, index) => {
    const key = addDays(monday, index);
    return { label, key, pnl: null, isToday: key === today, source: null };
  });
  for (const day of days) {
    const entered = calendarPnl?.[day.key];
    if (typeof entered === "number" && Number.isFinite(entered)) {
      day.pnl = entered;
      day.source = "CALENDAR";
    }
  }
  for (const trade of trades) {
    if (trade.status !== "CLOSED" || !trade.closedAt || trade.realizedPnl == null || !Number.isFinite(trade.realizedPnl)) continue;
    const closed = new Date(trade.closedAt);
    if (!Number.isFinite(closed.getTime())) continue;
    const day = days.find((item) => item.key === nyDateKey(closed));
    if (!day || day.source === "CALENDAR") continue;
    day.pnl = (day.pnl ?? 0) + trade.realizedPnl;
    day.source = "OBSERVED";
  }
  // No evidence for any day → the week total is unknown ("—"), never a made-up $0.00.
  const total = days.some((day) => day.pnl != null) ? days.reduce((sum, day) => sum + (day.pnl ?? 0), 0) : null;
  return { days, total };
}
