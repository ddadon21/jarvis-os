/**
 * Finance privacy lock: a passcode Dwight sets once, stored only as a salted scrypt hash
 * on the PC (never in git, never in the browser). The Finances page stays covered until
 * the passcode is entered, and covers itself again when he leaves it or the tab is hidden.
 *
 * This is a privacy screen for showing JARVIS to someone, not account security: the
 * whole app is already behind the owner login when JARVIS_OWNER_PASSCODE is set.
 */
import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, isAbsolute, join } from "node:path";

export const PIN_PATTERN = /^\d{4,8}$/;

type Stored = { version: 1; salt: string; hash: string; setAt: string };

export function lockFilePath(): string {
  const dir = process.env.JARVIS_FINANCE_LOCK_DIR;
  return join(dir && isAbsolute(dir) ? dir : join(homedir(), ".jarvis"), "finance-lock.json");
}

export function hashPin(pin: string, salt = randomBytes(16).toString("hex")): Stored {
  return { version: 1, salt, hash: scryptSync(pin, salt, 32).toString("hex"), setAt: new Date().toISOString() };
}

export function pinMatches(pin: string, stored: Pick<Stored, "salt" | "hash">): boolean {
  if (!PIN_PATTERN.test(pin)) return false;
  const candidate = scryptSync(pin, stored.salt, 32);
  const expected = Buffer.from(stored.hash, "hex");
  return expected.length === candidate.length && timingSafeEqual(candidate, expected);
}

export async function readLock(path = lockFilePath()): Promise<Stored | null> {
  try {
    const value = JSON.parse(await readFile(path, "utf8")) as Stored;
    return value?.version === 1 && value.salt && value.hash ? value : null;
  } catch {
    return null;
  }
}

export async function writeLock(stored: Stored, path = lockFilePath()): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const temporary = `${path}.${randomBytes(6).toString("hex")}.tmp`;
  await writeFile(temporary, JSON.stringify(stored), { mode: 0o600 });
  await rename(temporary, path);
}

/** Simple in-memory attempt limiter: 5 wrong passcodes per 5 minutes per server process. */
const attempts = globalThis as typeof globalThis & { __jarvisFinanceLockAttempts?: number[] };
export function tooManyAttempts(now = Date.now()): boolean {
  const recent = (attempts.__jarvisFinanceLockAttempts ?? []).filter((at) => now - at < 5 * 60_000);
  attempts.__jarvisFinanceLockAttempts = recent;
  return recent.length >= 5;
}
export function recordFailedAttempt(now = Date.now()) {
  attempts.__jarvisFinanceLockAttempts = [...(attempts.__jarvisFinanceLockAttempts ?? []), now];
}
export function clearAttempts() {
  attempts.__jarvisFinanceLockAttempts = [];
}
