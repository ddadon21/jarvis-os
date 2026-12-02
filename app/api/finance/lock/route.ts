import { clearAttempts, hashPin, PIN_PATTERN, pinMatches, readLock, recordFailedAttempt, tooManyAttempts, writeLock } from "../../../../lib/finance-lock";

export const runtime = "nodejs";

const noStore = { headers: { "Cache-Control": "no-store" } };

export async function GET() {
  const stored = await readLock();
  return Response.json({ ok: true, configured: Boolean(stored) }, noStore);
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { action?: string; pin?: string; currentPin?: string } | null;
  const pin = typeof body?.pin === "string" ? body.pin.trim() : "";
  const stored = await readLock();

  if (body?.action === "set") {
    if (!PIN_PATTERN.test(pin)) return Response.json({ ok: false, error: "Use 4 to 8 digits." }, { status: 400, ...noStore });
    if (stored) {
      // Changing an existing passcode requires the current one.
      if (tooManyAttempts()) return Response.json({ ok: false, error: "Too many attempts. Try again in a few minutes." }, { status: 429, ...noStore });
      const current = typeof body.currentPin === "string" ? body.currentPin.trim() : "";
      if (!pinMatches(current, stored)) {
        recordFailedAttempt();
        return Response.json({ ok: false, error: "Current passcode is wrong." }, { status: 401, ...noStore });
      }
    }
    await writeLock(hashPin(pin));
    clearAttempts();
    return Response.json({ ok: true, configured: true }, noStore);
  }

  if (body?.action === "unlock") {
    if (!stored) return Response.json({ ok: false, error: "No finance passcode set yet." }, { status: 409, ...noStore });
    if (tooManyAttempts()) return Response.json({ ok: false, error: "Too many attempts. Try again in a few minutes." }, { status: 429, ...noStore });
    if (!pinMatches(pin, stored)) {
      recordFailedAttempt();
      return Response.json({ ok: false, error: "Wrong passcode." }, { status: 401, ...noStore });
    }
    clearAttempts();
    return Response.json({ ok: true }, noStore);
  }

  return Response.json({ ok: false, error: "Unknown action." }, { status: 400, ...noStore });
}
