/**
 * LEAD DOMAIN LOGIC (Annie lead business) — pure, no IO.
 *
 * A lead's workflow status is derived from Dwight's recorded decisions (an append-only audit
 * trail), never invented. With no decision on record, a lead is NEEDS VETTING (or VETTED when
 * the worker's own "Vetted?" column says TRUE). "Vetted" itself is not defined here; Dwight
 * decides what it means and marks it.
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

export type LeadKind = "PROBATE" | "PRE-FORECLOSURE" | "TAX SALE" | "OTHER";
export function leadKind(lead: Pick<StoredLead, "leadType">): LeadKind {
  const t = lead.leadType.toLowerCase();
  if (t.includes("probate") || t.includes("estate")) return "PROBATE";
  if (t.includes("foreclos")) return "PRE-FORECLOSURE";
  if (t.includes("tax")) return "TAX SALE";
  return "OTHER";
}

export function isRepeat(lead: Pick<StoredLead, "repeat">) {
  return Boolean(lead.repeat && lead.repeat.trim());
}

export function leadStatus(lead: StoredLead, events: LeadEvent[]): LeadStatus {
  const mine = events.filter((e) => e.key === lead.key);
  if (mine.length) return mine[mine.length - 1].status;
  return lead.vetted ? "VETTED" : "NEEDS_VETTING";
}

export function leadTrail(lead: StoredLead, events: LeadEvent[]) {
  return events.filter((e) => e.key === lead.key);
}

export type LeadFilter = "ALL" | "PROBATE" | "PRE-FORECLOSURE" | "TAX SALE" | "NOT VETTED" | "VETTED" | "REPEAT" | "READY FOR ANNIE" | "PASSED";
export const LEAD_FILTERS: LeadFilter[] = ["ALL", "PROBATE", "PRE-FORECLOSURE", "TAX SALE", "NOT VETTED", "VETTED", "READY FOR ANNIE", "REPEAT", "PASSED"];

export function matchesFilter(lead: StoredLead, status: LeadStatus, filter: LeadFilter) {
  switch (filter) {
    case "ALL": return true;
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
