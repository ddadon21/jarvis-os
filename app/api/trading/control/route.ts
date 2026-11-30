import { setObserverCommand, setPresentObserverCommand, type ObserverCommand } from "../../../../lib/trading-device-link";
import { requestIsOwner } from "../../../../lib/owner-auth";

export const runtime = "nodejs";

/**
 * Watch / pause the Observer. The pairing browser uses its controller token; any other device where
 * Dwight is logged in as owner (his phone) controls the Observer that is connected right now.
 */
export async function POST(request: Request) {
  const auth = request.headers.get("authorization");
  const token = auth?.startsWith("Bearer ") ? auth.slice(7) : null;
  const body = await request.json().catch(() => null) as { command?: ObserverCommand } | null;
  if (body?.command !== "WATCH" && body?.command !== "PAUSE") {
    return Response.json({ ok: false, error: "Command must be WATCH or PAUSE." }, { status: 400 });
  }
  if (token) {
    const link = await setObserverCommand(token, body.command);
    if (link) return Response.json({ ok: true, link });
  }
  if (requestIsOwner(request)) {
    const link = await setPresentObserverCommand(body.command);
    if (link) return Response.json({ ok: true, link });
    return Response.json({ ok: false, error: "The Observer isn't connected right now (is the PC on and the Observer running?)." }, { status: 409 });
  }
  return Response.json({ ok: false, error: "Log in as the owner, or use the browser that paired the Observer." }, { status: 401 });
}
