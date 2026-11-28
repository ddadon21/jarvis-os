import { getObserverLinkStatus, getPresentObserverLinkStatus } from "../../../../../lib/trading-device-link";
import { requestIsOwner } from "../../../../../lib/owner-auth";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const auth = request.headers.get("authorization");
  const token = auth?.startsWith("Bearer ") ? auth.slice(7) : null;
  if (token) {
    const link = await getObserverLinkStatus(token);
    if (link) return Response.json({ ok: true, paired: true, controller: true, link });
  }
  // Any logged-in owner (another browser, the phone) may see the paired Observer's
  // status read-only; only the pairing browser's controller token can steer it.
  if (requestIsOwner(request)) {
    const link = await getPresentObserverLinkStatus();
    if (link) return Response.json({ ok: true, paired: true, controller: false, link });
  }
  return Response.json({ ok: false, paired: false }, { status: 401 });
}
