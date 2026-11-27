/**
 * Independent verification of measured claims.
 *
 * A task that reports "check:<name>=<value>" evidence is only VERIFIED when the
 * Supervisor re-runs the same machine check itself and gets the same answer.
 * The agent's own claim is never enough. Self-contained (no app imports) so it
 * can be unit-tested directly with node --test.
 */

export type CheckGroup = "infra" | "security" | "integrations";

export type FreshChecks = Partial<Record<CheckGroup, string[]>>;

export type ClaimComparison = {
  matched: string[];
  mismatched: Array<{ key: string; claimed: string; fresh: string }>;
  unchecked: string[];
};

export type RecheckVerdict = {
  state: "VERIFIED" | "DISPUTED" | "OBSERVED";
  rationale: string;
};

const GROUP_KEYS: Record<CheckGroup, string[]> = {
  infra: ["runtime-cache", "durable", "durable-tables", "infra"],
  security: ["owner-passcode", "cron-secret", "supabase-server-key", "market-webhook-secret"],
  integrations: ["local-agent", "local-agent-version", "market-data", "last-bar", "last-trade-event", "integrations"],
};

/** Timestamps that can legitimately move forward between the claim and the re-check. */
const MOVES_FORWARD = new Set(["last-bar", "last-trade-event"]);

/** A claim older than this is not re-checked: live state may have legitimately changed since. */
export const RECHECK_WINDOW_MS = 30 * 60_000;

export function parseCheckEvidence(evidence: readonly string[]): Map<string, string> {
  const claims = new Map<string, string>();
  for (const line of evidence) {
    if (!line.startsWith("check:")) continue;
    const body = line.slice("check:".length);
    const eq = body.indexOf("=");
    if (eq <= 0) continue;
    claims.set(body.slice(0, eq).trim(), body.slice(eq + 1).trim());
  }
  return claims;
}

export function checkGroupFor(key: string): CheckGroup | null {
  for (const group of Object.keys(GROUP_KEYS) as CheckGroup[]) {
    if (GROUP_KEYS[group].includes(key)) return group;
  }
  return null;
}

/** Which checks have to be re-run to verify these claims. */
export function groupsToRecheck(claims: Map<string, string>): CheckGroup[] {
  const groups = new Set<CheckGroup>();
  for (const key of claims.keys()) {
    const group = checkGroupFor(key);
    if (group) groups.add(group);
  }
  return [...groups];
}

export function compareClaims(claimed: Map<string, string>, fresh: Map<string, string>): ClaimComparison {
  const result: ClaimComparison = { matched: [], mismatched: [], unchecked: [] };
  for (const [key, value] of claimed) {
    const now = fresh.get(key);
    if (now === undefined) {
      result.unchecked.push(key);
    } else if (now === value) {
      result.matched.push(key);
    } else if (MOVES_FORWARD.has(key) && (value === "none" || now > value)) {
      result.matched.push(key);
    } else {
      result.mismatched.push({ key, claimed: value, fresh: now });
    }
  }
  return result;
}

export function recheckVerdict(comparison: ClaimComparison): RecheckVerdict {
  if (comparison.mismatched.length) {
    const diffs = comparison.mismatched.map((m) => `${m.key} claimed ${m.claimed}, re-check found ${m.fresh}`).join("; ");
    return { state: "DISPUTED", rationale: `Supervisor re-ran the checks and the claim did not hold: ${diffs}.` };
  }
  if (!comparison.matched.length) {
    return { state: "OBSERVED", rationale: "Measured evidence is attached, but none of it could be re-checked independently." };
  }
  const partial = comparison.unchecked.length ? ` Not re-checkable: ${comparison.unchecked.join(", ")}.` : "";
  return {
    state: "VERIFIED",
    rationale: `Supervisor independently re-ran the checks and confirmed ${comparison.matched.length} measurement(s): ${comparison.matched.join(", ")}.${partial}`,
  };
}

type VerifiableTask = {
  status: string;
  updatedAt: string;
  evidence: string[];
  verification?: { method?: string; checkedAt: string | null } | null;
};

/** True when a finished task carries measured claims that have not been re-checked since it last changed. */
export function needsRecheck(task: VerifiableTask, nowMs: number): boolean {
  if (task.status !== "DONE") return false;
  if (!parseCheckEvidence(task.evidence).size) return false;
  const updated = Date.parse(task.updatedAt);
  if (!Number.isFinite(updated) || nowMs - updated > RECHECK_WINDOW_MS) return false;
  const v = task.verification;
  if (v?.method === "RECHECK" && v.checkedAt && Date.parse(v.checkedAt) >= updated) return false;
  return true;
}

/** Merge the evidence of the fresh check runs into one lookup. */
export function freshClaims(fresh: FreshChecks): Map<string, string> {
  return parseCheckEvidence(Object.values(fresh).flatMap((lines) => lines ?? []));
}
