/**
 * LEAD DOMAIN LOGIC (Annie lead business) — pure, no IO.
 *
 * A lead's workflow status is derived from Dwight's recorded decisions (an append-only audit
 * trail), never invented. With no decision on record, a lead is VETTED only when it passes
 * Dwight's definition (vettingChecklist below), otherwise NEEDS VETTING.
 *
 * VETTED (Dwight, Nov 29): every contact detail we can get, notes on the property, and the
 * owner, so Ms. Annie can just call or reach out.
 */
import type { StoredLead } from "./jarvis-runtime";

export type LeadStatus = "NEEDS_VETTING" | "VETTED" | "PASSED" | "HELD" | "READY_FOR_ANNIE" | "DRAFTED_FOR_ANNIE" | "MOVED_TO_PIPELINE";
export const LEAD_STATUS_LABEL: Record<LeadStatus, string> = {
  NEEDS_VETTING: "NEEDS VETTING",
  VETTED: "VETTED",
  PASSED: "PASSED",
  HELD: "HELD",
  READY_FOR_ANNIE: "READY FOR ANNIE",
  DRAFTED_FOR_ANNIE: "DRAFTED FOR ANNIE",
  MOVED_TO_PIPELINE: "IN MY PIPELINE",
};
/** Statuses Dwight can set by hand (DRAFTED is recorded only when JARVIS actually creates the draft). */
export const SETTABLE_STATUSES: LeadStatus[] = ["NEEDS_VETTING", "VETTED", "PASSED", "HELD", "READY_FOR_ANNIE", "MOVED_TO_PIPELINE"];

export type LeadEvent = {
  key: string;
  status: LeadStatus;
  at: string;
  by: "DWIGHT" | "JARVIS";
  /** What was prepared (e.g. "Gmail draft to Annie, 4 leads"). */
  note?: string;
};

export type LeadKind = "FSBO" | "TIRED LANDLORD" | "PROBATE" | "PRE-FORECLOSURE" | "TAX SALE" | "OTHER";
export function leadKind(lead: Pick<StoredLead, "leadType">): LeadKind {
  const t = lead.leadType.toLowerCase();
  if (t.includes("fsbo") || t.includes("by owner")) return "FSBO";
  if (t.includes("landlord") || t.includes("rental")) return "TIRED LANDLORD";
  if (t.includes("probate") || t.includes("estate")) return "PROBATE";
  if (t.includes("foreclos")) return "PRE-FORECLOSURE";
  if (t.includes("tax")) return "TAX SALE";
  return "OTHER";
}

export type VettingItem = { label: string; done: boolean; detail: string };
/** Dwight's definition of vetted, checked against the facts on the lead (TBD counts as missing). */
export function vettingChecklist(lead: StoredLead): VettingItem[] {
  const has = (v?: string) => Boolean(v && v.trim() && !/^tbd\b/i.test(v.trim()));
  const contact = [lead.phone && `phone ${lead.phone}`, lead.representativeAddress && `mail to ${lead.representativeAddress}`].filter(Boolean) as string[];
  const owner = has(lead.ownerOrEstate) || has(lead.representative) || /\bowner\b|\bowned\b|\bestate\b|\blandlord\b/i.test(lead.notes ?? "");
  const items: VettingItem[] = [
    { label: "CONTACT INFO", done: contact.length > 0, detail: contact.length ? contact.join(" · ") : "No phone or mailing address yet" },
    { label: "OWNER", done: owner, detail: lead.ownerOrEstate || lead.representative || (owner ? "In the notes" : "Owner not identified yet") },
    { label: "PROPERTY NOTES", done: has(lead.notes) || has(lead.firstRead), detail: has(lead.notes) || has(lead.firstRead) ? "Written" : "No property notes yet" },
    { label: "PROPERTY FACTS", done: has(lead.address) && (has(lead.price) || has(lead.sqft) || has(lead.beds)), detail: [lead.price, lead.beds && `${lead.beds} bd`, lead.sqft && `${lead.sqft} sqft`].filter(Boolean).join(" · ") || "Address/price/size missing" },
  ];
  if (lead.phone) items.push({ label: "DNC CHECKED", done: Boolean(lead.dncChecked), detail: lead.dncChecked ? "Checked" : "Phone not DNC-checked yet (required before Annie calls)" });
  return items;
}
export const isVettingComplete = (lead: StoredLead) => vettingChecklist(lead).every((i) => i.done);

/* ───────── Outcomes (what happened after Annie got the lead) ───────── */
export type LeadOutcome = "NO RESPONSE" | "CONTACTED" | "INTERESTED" | "APPOINTMENT" | "LISTED" | "UNDER CONTRACT" | "CLOSED" | "NOT A FIT";
export const LEAD_OUTCOMES: LeadOutcome[] = ["NO RESPONSE", "CONTACTED", "INTERESTED", "APPOINTMENT", "LISTED", "UNDER CONTRACT", "CLOSED", "NOT A FIT"];
export type OutcomeEvent = { key: string; outcome: LeadOutcome; at: string; by: "DWIGHT"; note?: string; /** Money actually received for a CLOSED lead. */ amount?: number | null };
/** Revenue model (Dwight, Nov 29): paid per closing. The fee amount is set by Dwight. */
export type RevenueModel = { model: "PER_CLOSING"; feePerClosing: number | null };

/** Latest recorded outcome; otherwise what Annie's own sheet says (Contacted / Call Result). */
export function leadOutcome(lead: StoredLead, outcomes: OutcomeEvent[]): { outcome: string | null; source: "DWIGHT" | "ANNIE SHEET" | null; at?: string } {
  const mine = outcomes.filter((o) => o.key === lead.key);
  if (mine.length) return { outcome: mine[mine.length - 1].outcome, source: "DWIGHT", at: mine[mine.length - 1].at };
  if (lead.callResult) return { outcome: lead.callResult.toUpperCase(), source: "ANNIE SHEET" };
  if (lead.contacted) return { outcome: "CONTACTED", source: "ANNIE SHEET" };
  return { outcome: null, source: null };
}

export function annieEconomics(leads: StoredLead[], outcomes: OutcomeEvent[], model: RevenueModel) {
  const delivered = leads.filter((l) => l.origin === "NIGHTLY").length;
  const latestByKey = new Map<string, OutcomeEvent>();
  for (const o of outcomes) latestByKey.set(o.key, o);
  const closed = [...latestByKey.values()].filter((o) => o.outcome === "CLOSED");
  const realized = closed.reduce((sum, o) => sum + (o.amount ?? 0), 0);
  const contacted = leads.filter((l) => leadOutcome(l, outcomes).outcome && leadOutcome(l, outcomes).outcome !== "NO RESPONSE").length;
  return {
    delivered,
    contacted,
    closings: closed.length,
    realized,
    unpricedClosings: closed.filter((o) => o.amount == null).length,
    closeRate: delivered ? closed.length / delivered : null,
    valuePerLead: delivered && realized ? realized / delivered : null,
    feePerClosing: model.feePerClosing,
  };
}

export function isRepeat(lead: Pick<StoredLead, "repeat">) {
  return Boolean(lead.repeat && lead.repeat.trim());
}

export function leadStatus(lead: StoredLead, events: LeadEvent[]): LeadStatus {
  const mine = events.filter((e) => e.key === lead.key);
  if (mine.length) return mine[mine.length - 1].status;
  return isVettingComplete(lead) ? "VETTED" : "NEEDS_VETTING";
}

export function leadTrail(lead: StoredLead, events: LeadEvent[]) {
  return events.filter((e) => e.key === lead.key);
}

export type LeadFilter = "ALL" | "HOT" | "FSBO" | "TIRED LANDLORD" | "PROBATE" | "PRE-FORECLOSURE" | "TAX SALE" | "NOT VETTED" | "VETTED" | "REPEAT" | "READY FOR ANNIE" | "PASSED";
export const LEAD_FILTERS: LeadFilter[] = ["ALL", "HOT", "FSBO", "TIRED LANDLORD", "PROBATE", "PRE-FORECLOSURE", "TAX SALE", "NOT VETTED", "VETTED", "READY FOR ANNIE", "REPEAT", "PASSED"];

export function matchesFilter(lead: StoredLead, status: LeadStatus, filter: LeadFilter) {
  switch (filter) {
    case "ALL": return true;
    case "HOT": return /hot/i.test(lead.status ?? "");
    case "FSBO": case "TIRED LANDLORD":
    case "PROBATE": case "PRE-FORECLOSURE": case "TAX SALE": return leadKind(lead) === filter;
    case "NOT VETTED": return status === "NEEDS_VETTING";
    case "VETTED": return status === "VETTED";
    case "REPEAT": return isRepeat(lead);
    case "READY FOR ANNIE": return status === "READY_FOR_ANNIE";
    case "PASSED": return status === "PASSED";
  }
}

export function leadCounts(leads: StoredLead[], events: LeadEvent[]) {
  const counts = { total: leads.length, needsVetting: 0, vetted: 0, ready: 0, drafted: 0, passed: 0, pipeline: 0, repeats: 0 };
  for (const lead of leads) {
    const s = leadStatus(lead, events);
    if (s === "NEEDS_VETTING") counts.needsVetting += 1;
    if (s === "VETTED") counts.vetted += 1;
    if (s === "READY_FOR_ANNIE") counts.ready += 1;
    if (s === "DRAFTED_FOR_ANNIE") counts.drafted += 1;
    if (s === "PASSED") counts.passed += 1;
    if (s === "MOVED_TO_PIPELINE") counts.pipeline += 1;
    if (isRepeat(lead)) counts.repeats += 1;
  }
  return counts;
}

/** Plain-text body for a Gmail DRAFT to Annie (Dwight reviews and sends it himself). Facts only. */
export function annieDraftBody(leads: StoredLead[]) {
  const lines = leads.map((l, i) => {
    const where = [l.address, l.city].filter(Boolean).join(", ") || l.ownerOrEstate || "Address not confirmed";
    const facts = [l.leadType, l.saleDate && `sale ${l.saleDate}`, l.price && `price ${l.price}`, l.parcel && `parcel ${l.parcel}`].filter(Boolean).join(" · ");
    const extra = [l.ownerOrEstate && `Owner/estate: ${l.ownerOrEstate}`, l.representative && `Rep: ${l.representative}`, l.firstRead && `Notes: ${l.firstRead}`, l.source && `Source: ${l.source}`].filter(Boolean).join("\n   ");
    return `${i + 1}. ${where}\n   ${facts}${extra ? `\n   ${extra}` : ""}`;
  });
  return `Hi Ms. Annie,\n\nHere ${leads.length === 1 ? "is a lead" : `are ${leads.length} leads`} from the Gwinnett legal notices:\n\n${lines.join("\n\n")}\n\nFacts are from the public notices; anything not confirmed is left out.\n\nDwight`;
}
