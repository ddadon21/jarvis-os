import { googleAccessToken } from "./google-workspace";
import { readStoredJson, writeStoredJson } from "./jarvis-runtime";
import { notify } from "./notify";

/**
 * Watches Dwight's Gmail for new emails from Ms. Annie (ANNIE_EMAIL) and notifies
 * Dwight once per message (push + text by default). Read-only on Gmail.
 */

type Seen = { ids: string[]; checkedAt: string | null };
const KEEP = 300;

export async function checkAnnieReplies(): Promise<{ checked: boolean; newReplies: number; note: string }> {
  const annie = process.env.ANNIE_EMAIL?.trim();
  if (!annie) return { checked: false, newReplies: 0, note: "ANNIE_EMAIL not set" };
  const auth = await googleAccessToken();
  if (!auth) return { checked: false, newReplies: 0, note: "Google not connected" };

  const headers = { Authorization: `Bearer ${auth.token}` };
  const list = await fetch(
    `https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=20&q=${encodeURIComponent(`from:${annie} newer_than:3d`)}`,
    { headers },
  );
  if (!list.ok) return { checked: false, newReplies: 0, note: `Gmail list HTTP ${list.status}` };
  const ids = ((await list.json()) as { messages?: Array<{ id: string }> }).messages?.map((m) => m.id) ?? [];

  const seen = (await readStoredJson<Seen>("annie-replies")) ?? { ids: [], checkedAt: null };
  const firstRun = seen.checkedAt === null;
  const fresh = ids.filter((id) => !seen.ids.includes(id));

  // On the very first check, remember what is already there instead of notifying about old mail.
  if (!firstRun) {
    for (const id of fresh.slice(0, 5)) {
      const message = await fetch(
        `https://gmail.googleapis.com/gmail/v1/users/me/messages/${id}?format=metadata&metadataHeaders=Subject&metadataHeaders=From`,
        { headers },
      );
      if (!message.ok) continue;
      const body = (await message.json()) as { snippet?: string; payload?: { headers?: Array<{ name: string; value: string }> } };
      const subject = body.payload?.headers?.find((h) => h.name.toLowerCase() === "subject")?.value ?? "(no subject)";
      await notify({
        event: "annie.replied",
        title: `Ms. Annie replied: ${subject}`.slice(0, 120),
        message: (body.snippet ?? "").slice(0, 400),
        spoken: `Miss Annie emailed you about ${subject}.`,
        dedupeKey: `annie:${id}`,
        url: `https://mail.google.com/mail/u/0/#inbox/${id}`,
      });
    }
  }

  await writeStoredJson<Seen>("annie-replies", { ids: [...fresh, ...seen.ids].slice(0, KEEP), checkedAt: new Date().toISOString() });
  return { checked: true, newReplies: firstRun ? 0 : fresh.length, note: firstRun ? "first check: existing mail remembered" : `${fresh.length} new` };
}
