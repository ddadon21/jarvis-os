/**
 * Credit report on record (manual entry from the report Dwight pulled through ChatGPT's
 * Experian connection). Facts as reported; nothing here is estimated. Replace with each new pull.
 */
export type CreditReport = {
  bureau: string;
  model: string;
  score: number;
  range: [number, number];
  asOf: string;
  source: string;
  totalBalances: number;
  totalLimits: number;
  utilizationPct: number;
  availableCredit: number;
  openAccounts: number;
  oldestAccount: string;
  inquiries: number;
  collections: number;
  cards: Array<{ name: string; balance: number; limit: number; note: string }>;
  late: Array<{ account: string; issue: string }>;
  pastDue: Array<{ account: string; amount: number }>;
  /** Reported debts JARVIS can't itemize yet (not in net worth until the balance is known). */
  unitemized: Array<{ name: string; note: string }>;
};

export const CREDIT_REPORT: CreditReport = {
  bureau: "Experian",
  model: "VantageScore 3.0",
  score: 465,
  range: [300, 850],
  asOf: "2026-11-28",
  source: "Experian report via ChatGPT",
  totalBalances: 25511,
  totalLimits: 15600,
  utilizationPct: 77.04,
  availableCredit: 3581,
  openAccounts: 8,
  oldestAccount: "4 yr 10 mo",
  inquiries: 2,
  collections: 0,
  cards: [
    { name: "Capital One (Platinum)", balance: 2296, limit: 2000, note: "114.8% · over limit" },
    { name: "RBFCU World Card", balance: 668, limit: 600, note: "111.3% · over limit" },
    { name: "RBFCU Platinum Premier (authorized user)", balance: 8919, limit: 12500, note: "71.4% · not your debt, but it counts on your report" },
  ],
  late: [
    { account: "Capital One", issue: "60 days late, Nov 2026" },
    { account: "RBFCU World Card ($600 limit)", issue: "60 days late, Nov 2026" },
    { account: "Aidvantage student loans", issue: "History of 90 and 120+ day late payments" },
    { account: "RBFCU Platinum Premier ($12,500)", issue: "On time throughout 2026" },
  ],
  pastDue: [
    { account: "Capital One", amount: 188 },
    { account: "RBFCU World Card", amount: 60 },
  ],
  unitemized: [{ name: "Aidvantage student loans", note: "On the report; balance not itemized in what was shared" }],
};

export const SCORE_BANDS: Array<{ label: string; min: number; max: number }> = [
  { label: "DEEP SUBPRIME", min: 300, max: 499 },
  { label: "SUBPRIME", min: 500, max: 600 },
  { label: "NEAR PRIME", min: 601, max: 660 },
  { label: "PRIME", min: 661, max: 780 },
  { label: "SUPER PRIME", min: 781, max: 850 },
];
export const scoreBand = (score: number) => SCORE_BANDS.find((b) => score >= b.min && score <= b.max) ?? SCORE_BANDS[0];
/** A report older than this is shown as stale. */
export const CREDIT_STALE_DAYS = 35;
export function creditReportAgeDays(report: CreditReport, now = Date.now()) {
  return Math.floor((now - Date.parse(report.asOf + "T12:00:00Z")) / 86_400_000);
}
