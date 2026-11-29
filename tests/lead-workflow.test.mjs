import test from 'node:test';
import assert from 'node:assert/strict';
import { leadFromSheetRow } from '../lib/lead-sheet-row.ts';
import { vettingChecklist, isVettingComplete, leadStatus, leadKind, annieEconomics, leadOutcome } from '../lib/lead-workflow.ts';

// Header layouts from two real tabs (the column order differs between tabs).
const H27 = ["Address","City","Listing Link","Price","Days on Market","Owner Phone","DNC Checked","Status","Notes","Comps (recent sales)","Contacted","Call Result","Call Notes","Beds","Baths","Sqft","$/Sqft","Year Built","Lead Type","Views","Saves","Source","Date Found"];
const H20 = ["Address","City","Listing Link","Price","Days on Market","Owner Phone","DNC Checked","Status","Angle","Contacted","Call Result","Call Notes","Beds","Baths","Sqft","$/Sqft","Year Built","Community","Views","Saves","Source","Date Found"];

test('maps columns by header name, TBD counts as missing', () => {
  const row = ["1 Test Way","Testville, GA 30000","View on Zillow","$200,000","TBD","TBD (get from Zillow page)","FALSE","","NEW FSBO. Vet: days.","TBD (add during vetting)","FALSE","","","3","2","1,500","$133","","New FSBO","","","Zillow FSBO","2026-11-26"];
  const lead = leadFromSheetRow(H27, row, "Nov 27 Leads");
  assert.equal(lead.key, "1 test way testville, ga 30000");
  assert.equal(lead.phone, "");
  assert.equal(lead.comps, "");
  assert.equal(lead.origin, "NIGHTLY");
  assert.equal(leadKind(lead), "FSBO");
  assert.equal(isVettingComplete(lead), false);
  assert.equal(leadStatus(lead, []), "NEEDS_VETTING");
});

test('fully vetted lead (contact, owner, notes, facts, DNC) counts as VETTED', () => {
  const row = ["2 Test Ct","Testville, GA 30000","View on Zillow","$300,000","101","(555) 010-0000","TRUE","Hot","Owner since 2003, tired of showing it. Possible angle: comps.","FALSE","","","3","2.5","2,040","$147","2003","Test Station","298","18","Zillow FSBO","2026-11-19"];
  const lead = leadFromSheetRow(H20, row, "Nov 20 Leads");
  assert.equal(lead.notes.startsWith("Owner since"), true);
  assert.deepEqual(vettingChecklist(lead).filter((i) => !i.done).map((i) => i.label), []);
  assert.equal(leadStatus(lead, []), "VETTED");
  // Dwight's recorded decision wins over the checklist.
  assert.equal(leadStatus(lead, [{ key: lead.key, status: "PASSED", at: "2026-11-29T00:00:00Z", by: "DWIGHT" }]), "PASSED");
});

test('phone without DNC check is not vetted', () => {
  const lead = leadFromSheetRow(H20, ["3 Test Ln","X","","$1","","(555) 010-0001","FALSE","Warm","Owner is an estate.","","","","3","2","1000","","","","","","Zillow","2026-11-20"], "Nov 20 Leads");
  assert.equal(vettingChecklist(lead).find((i) => i.label === "DNC CHECKED").done, false);
});

test('outcomes: Annie sheet columns, then Dwight records; earnings only from recorded closings', () => {
  const a = leadFromSheetRow(H20, ["4 A St","X","","$1","","","FALSE","","","TRUE","Left voicemail","","","","","","","","","","Zillow",""], "Nov 20 Leads");
  const b = leadFromSheetRow(H20, ["5 B St","X","","$1","","","FALSE","","","FALSE","","","","","","","","","","","Zillow",""], "Nov 20 Leads");
  assert.deepEqual(leadOutcome(a, []), { outcome: "LEFT VOICEMAIL", source: "ANNIE SHEET" });
  const outcomes = [{ key: b.key, outcome: "CLOSED", at: "2026-12-01T00:00:00Z", by: "DWIGHT", amount: 2500 }];
  const e = annieEconomics([a, b], outcomes, { model: "PER_CLOSING", feePerClosing: null });
  assert.equal(e.delivered, 2);
  assert.equal(e.closings, 1);
  assert.equal(e.realized, 2500);
  assert.equal(e.contacted, 2);
});
