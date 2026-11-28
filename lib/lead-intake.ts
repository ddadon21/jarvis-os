import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, rename } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { getLeadStore, setLeadStore } from "./jarvis-runtime";
import { leadFromCsvRow, parseCsv } from "./lead-csv";

/**
 * Lead Generator intake (plain code, no AI): legal-notice PDFs/text dropped into
 * leadgen/inbox are read by the Python worker (python -m leadgen notices),
 * new leads are saved in JARVIS storage, and the files move to inbox/processed.
 * Runs on the PC that hosts JARVIS. Facts only: the worker never guesses.
 */

const run = promisify(execFile);
const ROOT = process.cwd();
const LEADGEN = path.join(ROOT, "leadgen");
export const LEAD_INBOX = path.join(LEADGEN, "inbox");
const PROCESSED = path.join(LEAD_INBOX, "processed");
const OUT = path.join(LEADGEN, "out");
const ACCEPTED = /\.(pdf|txt)$/i;
const MAX_LEADS_KEPT = 2000;

export type LeadIntakeResult = {
  ok: boolean;
  files: string[];
  newLeads: number;
  totalLeads: number;
  message: string;
  evidence: string[];
};

function python() {
  return process.env.JARVIS_PYTHON || (process.platform === "win32" ? "python" : "python3");
}

export async function runLeadIntake(now = new Date().toISOString()): Promise<LeadIntakeResult> {
  if (!existsSync(path.join(LEADGEN, "__main__.py"))) {
    return { ok: false, files: [], newLeads: 0, totalLeads: 0, message: "Lead worker not found (leadgen folder missing from this JARVIS copy).", evidence: ["leadgen=missing"] };
  }
  await mkdir(PROCESSED, { recursive: true });
  const files = (await readdir(LEAD_INBOX, { withFileTypes: true }))
    .filter((entry) => entry.isFile() && ACCEPTED.test(entry.name))
    .map((entry) => entry.name)
    .sort();
  const store = await getLeadStore();
  if (!files.length) {
    return {
      ok: true, files: [], newLeads: 0, totalLeads: store.leads.length,
      message: `No new legal notices. Drop this week's Gwinnett legal-notice PDF into leadgen\\inbox. ${store.leads.length} lead(s) on file.`,
      evidence: [`leads-on-file=${store.leads.length}`, "inbox=empty"],
    };
  }

  const stamp = now.replace(/[:.]/g, "-");
  const csvPath = path.join(OUT, `notices-${stamp}.csv`);
  try {
    await mkdir(OUT, { recursive: true });
    await run(python(), ["-m", "leadgen", "notices", ...files.map((name) => path.join(LEAD_INBOX, name)), "--out", csvPath], {
      cwd: ROOT,
      timeout: 120_000,
      windowsHide: true,
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message.split("\n").slice(-3).join(" ").slice(0, 300) : "unknown error";
    const hint = /pypdf/i.test(detail) ? " Run: python -m pip install -r leadgen\\requirements.txt" : /ENOENT|not recognized/i.test(detail) ? " Python was not found; install Python or set JARVIS_PYTHON." : "";
    return { ok: false, files, newLeads: 0, totalLeads: store.leads.length, message: `Lead worker failed: ${detail}.${hint}`, evidence: ["leadgen=failed"] };
  }

  const rows = parseCsv(await readFile(csvPath, "utf8"));
  const known = new Set(store.leads.map((lead) => lead.key));
  const fresh = rows.map(leadFromCsvRow).filter((lead) => lead.key && !known.has(lead.key));
  for (const name of files) {
    await rename(path.join(LEAD_INBOX, name), path.join(PROCESSED, `${stamp}-${name}`)).catch(() => undefined);
  }
  const next = {
    updatedAt: now,
    leads: [...fresh, ...store.leads].slice(0, MAX_LEADS_KEPT),
    processedFiles: [...files, ...store.processedFiles].slice(0, 200),
  };
  await setLeadStore(next);
  const byType = fresh.reduce<Record<string, number>>((acc, lead) => ({ ...acc, [lead.leadType || "Other"]: (acc[lead.leadType || "Other"] ?? 0) + 1 }), {});
  const breakdown = Object.entries(byType).map(([type, count]) => `${count} ${type}`).join(", ");
  return {
    ok: true,
    files,
    newLeads: fresh.length,
    totalLeads: next.leads.length,
    message: `Read ${files.length} notice file(s): ${fresh.length} new lead(s)${breakdown ? ` (${breakdown})` : ""}. CSV for the Candidates tab: leadgen\\out\\${path.basename(csvPath)}.`,
    evidence: [`notice-files=${files.length}`, `new-leads=${fresh.length}`, `leads-on-file=${next.leads.length}`, `csv=${path.basename(csvPath)}`],
  };
}
