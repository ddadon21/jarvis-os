/**
 * Nightly leads -> JARVIS (server only, read-only).
 *
 * The nightly run copies each vetted day tab ("<Mon D> Leads") into Ms. Annie's Google Sheet.
 * JARVIS reads those tabs with Google's read-only Sheets scope and keeps a copy, so the Leads
 * scene shows the same vetted leads, plus Annie's own Contacted / Call Result / Call Notes.
 * Columns are matched by header name (tab layouts differ). JARVIS never writes to the sheet.
 */
import { googleAccessToken } from "./google-workspace";
import { readStoredJson, writeStoredJson, type StoredLead } from "./jarvis-runtime";
import { leadFromSheetRow } from "./lead-sheet-row";

export const ANNIE_SHEET_ID = "1-1kW5dCvwWapZnBbexlku14jlTFTe5W52UKf4FDocak";
const STORE_KEY = "annie-sheet-leads-v1";
const SYNC_EVERY_MS = 30 * 60_000;

export type AnnieSheetStore = { syncedAt: string | null; tabs: string[]; leads: StoredLead[]; error: string | null };

export async function getAnnieSheetLeads(): Promise<AnnieSheetStore> {
  return (await readStoredJson<AnnieSheetStore>(STORE_KEY).catch(() => null)) ?? { syncedAt: null, tabs: [], leads: [], error: null };
}

/** Reads every "<date> Leads" tab. Keeps the previous copy if Google can't be reached. */
export async function syncAnnieSheet(force = false): Promise<AnnieSheetStore> {
  const current = await getAnnieSheetLeads();
  if (!force && current.syncedAt && Date.now() - Date.parse(current.syncedAt) < SYNC_EVERY_MS && !current.error) return current;
  const auth = await googleAccessToken().catch(() => null);
  const fail = async (error: string) => { const next = { ...current, error }; await writeStoredJson(STORE_KEY, next); return next; };
  if (!auth) return fail("Google isn't connected to JARVIS.");
  const headers = { Authorization: `Bearer ${auth.token}` };
  const meta = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${ANNIE_SHEET_ID}?fields=sheets.properties.title`, { headers });
  if (!meta.ok) {
    const body = (await meta.json().catch(() => ({}))) as { error?: { message?: string } };
    const msg = body.error?.message ?? `HTTP ${meta.status}`;
    return fail(meta.status === 403 && /scope|insufficient/i.test(msg)
      ? "JARVIS needs permission to read Annie's sheet: reconnect Google (one time)."
      : /has not been used|disabled/i.test(msg) ? "Turn on the Google Sheets API in your Google Cloud project, then try again." : `Sheets: ${msg}`);
  }
  const titles = (((await meta.json()) as { sheets?: Array<{ properties?: { title?: string } }> }).sheets ?? [])
    .map((s) => s.properties?.title ?? "").filter((t) => /\bleads\b/i.test(t));
  const ranges = titles.map((t) => `ranges=${encodeURIComponent(`'${t.replace(/'/g, "''")}'!A1:Z400`)}`).join("&");
  if (!titles.length) { const next = { syncedAt: new Date().toISOString(), tabs: [], leads: [], error: null }; await writeStoredJson(STORE_KEY, next); return next; }
  const values = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${ANNIE_SHEET_ID}/values:batchGet?${ranges}`, { headers });
  if (!values.ok) return fail(`Sheets read failed (HTTP ${values.status}).`);
  const body = (await values.json()) as { valueRanges?: Array<{ values?: string[][] }> };
  const seen = new Map<string, StoredLead>();
  // Newest tab last so the latest copy of a repeated address wins.
  (body.valueRanges ?? []).forEach((range, i) => {
    const [head, ...rows] = range.values ?? [];
    if (!head) return;
    for (const row of rows) {
      const lead = leadFromSheetRow(head, row, titles[i]);
      if (lead) {
        const earlier = seen.get(lead.key);
        if (earlier && !lead.repeat) lead.repeat = `REPEAT (first in ${earlier.tab})`;
        seen.set(lead.key, lead);
      }
    }
  });
  const next = { syncedAt: new Date().toISOString(), tabs: titles, leads: [...seen.values()].reverse(), error: null };
  await writeStoredJson(STORE_KEY, next);
  return next;
}
