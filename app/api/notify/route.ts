import { getNotificationLog } from "../../../lib/jarvis-runtime";
import { notify, notifyConfig, routeFor, type NotifyChannel, type NotifyEvent } from "../../../lib/notify";
import { requestIsOwner } from "../../../lib/owner-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const EVENTS: NotifyEvent[] = ["trade.closed", "trade.breakeven_hint", "leads.ready", "annie.replied", "approval.needed", "agent.failed"];

/** Which channels are configured, how each event is routed, and the latest notifications. */
export async function GET() {
  const log = await getNotificationLog();
  return Response.json(
    { ok: true, configured: notifyConfig(), routes: Object.fromEntries(EVENTS.map((event) => [event, routeFor(event)])), recent: log.slice(0, 20) },
    { headers: { "Cache-Control": "no-store" } },
  );
}

/** Owner-only test: { "action": "TEST", "channels"?: ["push","sms","call","email"] } */
export async function POST(request: Request) {
  if (!requestIsOwner(request)) return Response.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  const body = (await request.json().catch(() => ({}))) as { action?: string; channels?: string[] };
  if (body.action !== "TEST") return Response.json({ ok: false, error: "Unsupported action" }, { status: 400 });
  const configured = notifyConfig();
  const channels = (body.channels ?? Object.entries(configured).filter(([, on]) => on).map(([channel]) => channel))
    .filter((channel): channel is NotifyChannel => channel in configured);
  const record = await notify({
    event: "test",
    title: "Test notification",
    message: "If you can read this, JARVIS can reach you here.",
    spoken: "Test call. If you can hear this, Jarvis can call you with trade and lead updates.",
    channels,
  });
  return Response.json({ ok: record.outcomes.some((item) => item.ok), record });
}
