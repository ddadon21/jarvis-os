import { getLeadStore } from "../../../lib/jarvis-runtime";
import { LEAD_INBOX } from "../../../lib/lead-intake";
import { SETTABLE_STATUSES, type LeadStatus } from "../../../lib/lead-workflow";
import { appendLeadEvents, getAnnieMail, getLeadEvents, prepareAnnieDraft, routingMode } from "../../../lib/annie-delivery";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Seller leads imported by the Lead Generator, Dwight's decisions on them, and the verifiable
 * Annie mail state (owner session or automation secret required by middleware).
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const limit = Math.min(2000, Math.max(1, Number(url.searchParams.get("limit")) || 50));
  const type = url.searchParams.get("type")?.toLowerCase() ?? "";
  const store = await getLeadStore();
  const leads = store.leads.filter((lead) => !type || lead.leadType.toLowerCase().includes(type)).slice(0, limit);
  const withWorkflow = url.searchParams.get("workflow") === "1";
  const [events, mail] = withWorkflow ? await Promise.all([getLeadEvents(), getAnnieMail(url.searchParams.get("refresh") === "1")]) : [undefined, undefined];
  return Response.json(
    { ok: true, updatedAt: store.updatedAt, total: store.leads.length, processedFiles: store.processedFiles.length, inbox: LEAD_INBOX, leads, events, mail, routing: routingMode() },
    { headers: { "Cache-Control": "no-store" } },
  );
}

type Body = { action?: "SET_STATUS" | "DRAFT_FOR_ANNIE"; keys?: string[]; status?: LeadStatus; note?: string };

/** Records Dwight's decision on leads, or (on his click) prepares a Gmail DRAFT to Annie. Never sends. */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as Body;
  const store = await getLeadStore();
  const keys = Array.isArray(body.keys) ? body.keys.filter((k) => typeof k === "string").slice(0, 200) : [];
  const leads = store.leads.filter((lead) => keys.includes(lead.key));
  if (!leads.length) return Response.json({ ok: false, error: "Unknown lead." }, { status: 400 });

  if (body.action === "SET_STATUS") {
    if (!body.status || !SETTABLE_STATUSES.includes(body.status)) return Response.json({ ok: false, error: "Unknown status." }, { status: 400 });
    const at = new Date().toISOString();
    const events = await appendLeadEvents(leads.map((lead) => ({ key: lead.key, status: body.status!, at, by: "DWIGHT" as const, note: body.note?.slice(0, 300) })));
    return Response.json({ ok: true, events });
  }

  if (body.action === "DRAFT_FOR_ANNIE") {
    try {
      const draft = await prepareAnnieDraft(leads);
      return Response.json({ ok: true, ...draft, events: await getLeadEvents() });
    } catch (error) {
      return Response.json({ ok: false, error: error instanceof Error ? error.message : "Draft failed." }, { status: 502 });
    }
  }

  return Response.json({ ok: false, error: "Unknown action." }, { status: 400 });
}
