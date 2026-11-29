import { getLeadStore, type StoredLead } from "../../../lib/jarvis-runtime";
import { LEAD_INBOX } from "../../../lib/lead-intake";
import { LEAD_OUTCOMES, SETTABLE_STATUSES, type LeadOutcome, type LeadStatus } from "../../../lib/lead-workflow";
import {
  appendLeadEvents, appendOutcomes, getAnnieMail, getLeadEvents, getOutcomes, getRevenueModel, prepareAnnieDraft, routingMode, setRevenueModel,
} from "../../../lib/annie-delivery";
import { getAnnieSheetLeads, syncAnnieSheet } from "../../../lib/annie-sheet";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Every lead JARVIS knows: the legal-notice worker's, plus the nightly run's vetted leads read from Annie's sheet. */
async function allLeads(sync: boolean, force = false) {
  const [store, sheet] = await Promise.all([getLeadStore(), sync ? syncAnnieSheet(force).catch(() => getAnnieSheetLeads()) : getAnnieSheetLeads()]);
  const legal: StoredLead[] = store.leads.map((lead) => ({ ...lead, origin: lead.origin ?? "LEGAL_NOTICE" }));
  return { store, sheet, leads: [...sheet.leads, ...legal] };
}

/**
 * Seller leads, Dwight's decisions and outcomes, the revenue model, and verifiable Annie mail state
 * (owner session or automation secret required by middleware).
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const limit = Math.min(3000, Math.max(1, Number(url.searchParams.get("limit")) || 50));
  const type = url.searchParams.get("type")?.toLowerCase() ?? "";
  const withWorkflow = url.searchParams.get("workflow") === "1";
  const refresh = url.searchParams.get("refresh") === "1";
  const { store, sheet, leads: all } = await allLeads(withWorkflow, refresh);
  const leads = (withWorkflow ? all : store.leads).filter((lead) => !type || lead.leadType.toLowerCase().includes(type)).slice(0, limit);
  const [events, outcomes, revenue, mail] = withWorkflow
    ? await Promise.all([getLeadEvents(), getOutcomes(), getRevenueModel(), getAnnieMail(refresh)])
    : [undefined, undefined, undefined, undefined];
  return Response.json(
    {
      ok: true, updatedAt: store.updatedAt, total: store.leads.length, processedFiles: store.processedFiles.length, inbox: LEAD_INBOX, leads,
      events, outcomes, revenue, mail, routing: routingMode(),
      sheet: withWorkflow ? { syncedAt: sheet.syncedAt, tabs: sheet.tabs, count: sheet.leads.length, error: sheet.error } : undefined,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

type Body = {
  action?: "SET_STATUS" | "DRAFT_FOR_ANNIE" | "SET_OUTCOME" | "SET_REVENUE" | "SYNC_SHEET";
  keys?: string[]; status?: LeadStatus; outcome?: LeadOutcome; amount?: number | null; feePerClosing?: number | null; note?: string;
};

/** Records Dwight's decisions/outcomes, syncs Annie's sheet (read-only), or on his click drafts a Gmail to Annie. Never sends. */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as Body;

  if (body.action === "SYNC_SHEET") {
    const sheet = await syncAnnieSheet(true);
    return Response.json({ ok: !sheet.error, sheet: { syncedAt: sheet.syncedAt, tabs: sheet.tabs, count: sheet.leads.length, error: sheet.error } });
  }
  if (body.action === "SET_REVENUE") {
    const fee = body.feePerClosing == null ? null : Number(body.feePerClosing);
    if (fee != null && (!Number.isFinite(fee) || fee < 0 || fee > 10_000_000)) return Response.json({ ok: false, error: "Enter a fee like 1500." }, { status: 400 });
    return Response.json({ ok: true, revenue: await setRevenueModel(fee) });
  }

  const { leads: all } = await allLeads(false);
  const keys = Array.isArray(body.keys) ? body.keys.filter((k) => typeof k === "string").slice(0, 200) : [];
  const leads = all.filter((lead) => keys.includes(lead.key));
  if (!leads.length) return Response.json({ ok: false, error: "Unknown lead." }, { status: 400 });
  const at = new Date().toISOString();

  if (body.action === "SET_STATUS") {
    if (!body.status || !SETTABLE_STATUSES.includes(body.status)) return Response.json({ ok: false, error: "Unknown status." }, { status: 400 });
    const events = await appendLeadEvents(leads.map((lead) => ({ key: lead.key, status: body.status!, at, by: "DWIGHT" as const, note: body.note?.slice(0, 300) })));
    return Response.json({ ok: true, events });
  }
  if (body.action === "SET_OUTCOME") {
    if (!body.outcome || !LEAD_OUTCOMES.includes(body.outcome)) return Response.json({ ok: false, error: "Unknown outcome." }, { status: 400 });
    const amount = body.outcome === "CLOSED" && body.amount != null && Number.isFinite(Number(body.amount)) ? Number(body.amount) : null;
    const outcomes = await appendOutcomes(leads.map((lead) => ({ key: lead.key, outcome: body.outcome!, at, by: "DWIGHT" as const, note: body.note?.slice(0, 300), amount })));
    return Response.json({ ok: true, outcomes });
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
