/**
 * ANNIE DELIVERY WORKFLOW (server only).
 *
 * - Lead decisions: an append-only audit trail of what Dwight decided (and what JARVIS prepared).
 * - Gmail truth: drafts to Annie still waiting, emails actually sent to her, her replies, and the
 *   nightly run's own "JARVIS: lead list <tab> ready" reports. Read-only (gmail.readonly), except
 *   prepareAnnieDraft, which creates a DRAFT only after Dwight clicks; it never sends.
 */
import { createGmailDraft, googleAccessToken } from "./google-workspace";
import { readStoredJson, writeStoredJson, type StoredLead } from "./jarvis-runtime";
import { annieDraftBody, type LeadEvent, type OutcomeEvent, type RevenueModel } from "./lead-workflow";

const EVENTS_KEY = "lead-events-v1";
const MAX_EVENTS = 5000;

export function annieEmail() {
  return process.env.ANNIE_EMAIL?.trim() || "reevestoesellshomes@gmail.com";
}

export async function getLeadEvents(): Promise<LeadEvent[]> {
  const stored = await readStoredJson<LeadEvent[]>(EVENTS_KEY).catch(() => null);
  return Array.isArray(stored) ? stored : [];
}

export async function appendLeadEvents(events: LeadEvent[]) {
  const current = await getLeadEvents();
  const next = [...current, ...events].slice(-MAX_EVENTS);
  await writeStoredJson(EVENTS_KEY, next);
  return next;
}

const OUTCOMES_KEY = "lead-outcomes-v1";
const REVENUE_KEY = "annie-revenue-model-v1";

export async function getOutcomes(): Promise<OutcomeEvent[]> {
  const stored = await readStoredJson<OutcomeEvent[]>(OUTCOMES_KEY).catch(() => null);
  return Array.isArray(stored) ? stored : [];
}
export async function appendOutcomes(events: OutcomeEvent[]) {
  const next = [...(await getOutcomes()), ...events].slice(-MAX_EVENTS);
  await writeStoredJson(OUTCOMES_KEY, next);
  return next;
}
export async function getRevenueModel(): Promise<RevenueModel> {
  const stored = await readStoredJson<RevenueModel>(REVENUE_KEY).catch(() => null);
  return { model: "PER_CLOSING", feePerClosing: typeof stored?.feePerClosing === "number" ? stored.feePerClosing : null };
}
export async function setRevenueModel(feePerClosing: number | null) {
  const next: RevenueModel = { model: "PER_CLOSING", feePerClosing };
  await writeStoredJson(REVENUE_KEY, next);
  return next;
}

/* ───────── Gmail (verifiable state) ───────── */

export type MailItem = { id: string; subject: string; at: string | null; snippet: string };
export type NightlyReport = MailItem & { tab: string | null; hot: number | null; warm: number | null; watch: number | null };
export type AnnieMail = {
  connected: boolean;
  note: string;
  checkedAt: string;
  drafts: MailItem[];
  sent: MailItem[];
  replies: MailItem[];
  nightly: NightlyReport[];
};

let cache: { at: number; value: AnnieMail } | null = null;
const CACHE_MS = 2 * 60_000;

async function gmailList(token: string, path: "messages" | "drafts", q: string, max = 10): Promise<string[]> {
  const url = `https://gmail.googleapis.com/gmail/v1/users/me/${path}?maxResults=${max}&q=${encodeURIComponent(q)}`;
  const response = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (!response.ok) throw new Error(`Gmail ${path} HTTP ${response.status}`);
  const body = (await response.json()) as { messages?: Array<{ id: string }>; drafts?: Array<{ message?: { id: string } }> };
  return path === "drafts" ? (body.drafts ?? []).map((d) => d.message?.id).filter((id): id is string => Boolean(id)) : (body.messages ?? []).map((m) => m.id);
}

async function gmailMeta(token: string, id: string): Promise<MailItem | null> {
  const response = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${id}?format=metadata&metadataHeaders=Subject`, { headers: { Authorization: `Bearer ${token}` } });
  if (!response.ok) return null;
  const body = (await response.json()) as { internalDate?: string; snippet?: string; payload?: { headers?: Array<{ name: string; value: string }> } };
  const subject = body.payload?.headers?.find((h) => h.name.toLowerCase() === "subject")?.value ?? "(no subject)";
  const ms = Number(body.internalDate);
  return { id, subject, at: Number.isFinite(ms) ? new Date(ms).toISOString() : null, snippet: (body.snippet ?? "").slice(0, 300) };
}

function parseReport(item: MailItem): NightlyReport {
  const text = `${item.subject} ${item.snippet}`;
  const count = (word: string) => { const m = text.match(new RegExp(`(\\d+)\\s*${word}`, "i")); return m ? Number(m[1]) : null; };
  const tab = item.subject.match(/lead list (.+?)\s+(?:not\s+)?ready/i)?.[1]?.trim() ?? null;
  return { ...item, tab, hot: count("hot"), warm: count("warm"), watch: count("watch") };
}

/** One run sends two emails (Dwight + his phone alert); keep one report per tab per day. */
function dedupeReports(reports: NightlyReport[]) {
  const seen = new Set<string>();
  return reports.filter((r) => {
    const key = `${r.tab ?? r.subject}|${(r.at ?? "").slice(0, 10)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export async function getAnnieMail(force = false): Promise<AnnieMail> {
  if (!force && cache && Date.now() - cache.at < CACHE_MS) return cache.value;
  const checkedAt = new Date().toISOString();
  const empty = { drafts: [], sent: [], replies: [], nightly: [] };
  const auth = await googleAccessToken().catch(() => null);
  if (!auth) return { connected: false, note: "Google isn't connected to JARVIS, so drafts, sends and replies can't be verified.", checkedAt, ...empty };
  const annie = annieEmail();
  try {
    const [draftIds, sentIds, replyIds, nightlyIds] = await Promise.all([
      gmailList(auth.token, "drafts", `to:${annie}`, 10),
      gmailList(auth.token, "messages", `in:sent to:${annie} newer_than:90d`, 10),
      gmailList(auth.token, "messages", `from:${annie} newer_than:60d`, 10),
      gmailList(auth.token, "messages", `subject:"JARVIS: lead list" newer_than:45d`, 14),
    ]);
    const meta = async (ids: string[]) => (await Promise.all(ids.map((id) => gmailMeta(auth.token, id)))).filter((m): m is MailItem => m !== null);
    const [drafts, sent, replies, nightly] = await Promise.all([meta(draftIds), meta(sentIds), meta(replyIds), meta(nightlyIds)]);
    const value: AnnieMail = { connected: true, note: "Read from your Gmail (read-only).", checkedAt, drafts, sent, replies, nightly: dedupeReports(nightly.map(parseReport)) };
    cache = { at: Date.now(), value };
    return value;
  } catch (error) {
    return { connected: false, note: error instanceof Error ? error.message : "Gmail check failed", checkedAt, ...empty };
  }
}

/** Creates a Gmail DRAFT to Annie with the given leads (never sends) and records it in the audit trail. */
export async function prepareAnnieDraft(leads: StoredLead[]) {
  if (!leads.length) throw new Error("No leads selected.");
  const subject = `Gwinnett leads · ${leads.length} from legal notices`;
  const draft = await createGmailDraft({ to: annieEmail(), subject, body: annieDraftBody(leads) });
  const at = new Date().toISOString();
  await appendLeadEvents(leads.map((lead) => ({ key: lead.key, status: "DRAFTED_FOR_ANNIE" as const, at, by: "JARVIS" as const, note: `Gmail draft to Annie (${leads.length} lead${leads.length === 1 ? "" : "s"}), waiting for Dwight to send` })));
  cache = null;
  return { draftId: draft.id, subject };
}

/** Weekday = Annie mode, weekend = Dwight mode (New York time), matching the nightly run's rule. */
export function routingMode(now = new Date()) {
  const day = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short" }).format(now);
  return day === "Sat" || day === "Sun" ? "WEEKEND" : "WEEKDAY";
}
