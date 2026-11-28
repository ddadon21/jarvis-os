import { getLeadStore } from "../../../lib/jarvis-runtime";
import { LEAD_INBOX } from "../../../lib/lead-intake";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Seller leads imported by the Lead Generator (owner session or automation secret required by middleware). */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const limit = Math.min(500, Math.max(1, Number(url.searchParams.get("limit")) || 50));
  const type = url.searchParams.get("type")?.toLowerCase() ?? "";
  const store = await getLeadStore();
  const leads = store.leads.filter((lead) => !type || lead.leadType.toLowerCase().includes(type)).slice(0, limit);
  return Response.json(
    { ok: true, updatedAt: store.updatedAt, total: store.leads.length, inbox: LEAD_INBOX, leads },
    { headers: { "Cache-Control": "no-store" } },
  );
}
