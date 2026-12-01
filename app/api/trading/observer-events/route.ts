import { isDeepStrictEqual } from "node:util";
import { authenticateObserverDevice } from "../../../../lib/trading-device-link";
import { durableContext } from "../../../../lib/jarvis-db";
import { normalizeJournalEvent, observerJournalCutoff } from "../../../../lib/trading-journal-sync";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const cutoff = observerJournalCutoff(request, process.env.JARVIS_OBSERVER_JOURNAL_ACCEPT_FROM);
  if (cutoff === null) return Response.json({ ok: false, error: "Journal sync is disabled or needs protocol 2." }, { status: 409 });

  const auth = request.headers.get("authorization") ?? "";
  const device = await authenticateObserverDevice(request.headers.get("x-jarvis-device-id"), auth.startsWith("Bearer ") ? auth.slice(7).trim() : "");
  if (!device) return Response.json({ ok: false, error: "Observer device is not paired." }, { status: 401 });

  const body = await request.json().catch(() => null) as { events?: unknown[] } | null;
  if (!Array.isArray(body?.events) || body.events.length > 200) {
    return Response.json({ ok: false, error: "Invalid journal batch." }, { status: 422 });
  }

  const candidates = new Map<string, { event: NonNullable<ReturnType<typeof normalizeJournalEvent>>; raw: unknown }>();
  const rejected = new Set<string>();
  for (const raw of body.events) {
    const id = raw && typeof raw === "object" && "id" in raw && typeof raw.id === "string" ? raw.id : null;
    const event = normalizeJournalEvent(raw);
    if (!event || Date.parse(event.at) < cutoff) {
      if (id) rejected.add(id);
      continue;
    }
    const prior = candidates.get(event.id);
    if (prior && !isDeepStrictEqual(prior.raw, raw)) rejected.add(event.id);
    candidates.set(event.id, { event, raw });
  }
  for (const id of rejected) candidates.delete(id);
  if (!candidates.size) return Response.json({ ok: true, journalProtocol: 2, accepted: [], unacknowledged: body.events.length });

  const ctx = await durableContext();
  if (!ctx) return Response.json({ ok: false, error: "Durable storage unavailable." }, { status: 503 });

  const { error: writeError } = await ctx.db.from("trading_trade_events").upsert(
    Array.from(candidates.values(), ({ event, raw }) => ({
      workspace_id: ctx.workspaceId,
      client_event_id: event.id,
      trade_id: event.tradeId,
      type: event.type,
      at: event.at,
      symbol: event.symbol,
      side: event.side,
      quantity: event.quantity,
      price: event.price,
      stop_price: event.stopPrice,
      target_price: event.targetPrice,
      open_pnl: event.pnl,
      payload: { ...event.payload, currentPrice: event.currentPrice, source: "observer-journal", deviceId: device.deviceId },
      observer_device_id: device.deviceId,
      observer_raw: raw,
    })),
    { onConflict: "client_event_id", ignoreDuplicates: true },
  );
  if (writeError) {
    console.warn("Observer journal write failed", writeError.code);
    return Response.json({ ok: false, error: "Journal write failed." }, { status: 502 });
  }

  // A duplicate only acknowledges the identical observation from its original device.
  // If confirmation fails after commit, retrying this read/write pair is safe.
  const { data, error: readError } = await ctx.db.from("trading_trade_events")
    .select("client_event_id,observer_raw")
    .eq("workspace_id", ctx.workspaceId)
    .eq("observer_device_id", device.deviceId)
    .in("client_event_id", Array.from(candidates.keys()));
  if (readError) return Response.json({ ok: false, error: "Could not confirm journal write." }, { status: 502 });
  const accepted = (data ?? []).filter((row) => isDeepStrictEqual(row.observer_raw, candidates.get(row.client_event_id)?.raw))
    .map((row) => row.client_event_id as string);
  return Response.json({ ok: true, journalProtocol: 2, accepted, unacknowledged: body.events.length - accepted.length });
}
