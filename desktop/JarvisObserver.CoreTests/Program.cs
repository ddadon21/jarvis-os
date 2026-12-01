using JarvisObserver;

var failures = 0;
var passed = 0;
void Check(string name, bool condition, string? detail = null)
{
    if (condition) { passed++; return; }
    failures++;
    Console.Error.WriteLine($"FAIL {name}{(detail is null ? "" : ": " + detail)}");
}

var t0 = new DateTime(2026, 10, 5, 14, 0, 0, DateTimeKind.Utc);
DateTime T(double seconds) => t0.AddSeconds(seconds);
ExecutionRead R(string line, double s) => ExecutionRead.Parse("JARVIS_OCR_EXECUTION|" + line, T(s))!;

// ---- Parser ----
var parsed = R("STATUS=OPEN|SYMBOL=MNQ|SIDE=LONG|QTY=2|TYPE=|ENTRY=21,000.25|CURRENT=21004.5|STOP=20980|TARGET=21040|PNL=8.5", 0);
Check("parse status", parsed.Status == "OPEN");
Check("parse entry with comma", parsed.Entry == 21000.25);
Check("parse empty type is null", parsed.OrderType is null);
Check("parse pnl", parsed.Pnl == 8.5);
Check("parse rejects garbage", ExecutionRead.Parse("hello", T(0)) is null);
Check("parse multi-line picks execution line", ExecutionRead.Parse("noise\nJARVIS_OCR_EXECUTION|STATUS=FLAT\nmore", T(0))?.Status == "FLAT");

// ---- Full lifecycle ----
var life = new TradeLifecycle { DevicePrefix = "test" };
var events = new List<JournalEvent>();
void Feed(string line, double s) => events.AddRange(life.Observe(R(line, s)));

Feed("STATUS=FLAT", 0);
Feed("STATUS=PREPARING|SYMBOL=MNQ|SIDE=LONG|QTY=2|TYPE=LIMIT|ENTRY=21000|STOP=20980|TARGET=21040", 1);
Check("single preparing read is not confirmed", events.Count == 0);
Feed("STATUS=PREPARING|SYMBOL=MNQ|SIDE=LONG|QTY=2|TYPE=LIMIT|ENTRY=21000|STOP=20980|TARGET=21040", 2);
Check("preparing confirmed after two reads", events.Count == 1 && events[0].Type == "PREPARING", string.Join(",", events.Select(e => e.Type)));
Feed("STATUS=PENDING|SYMBOL=MNQ|SIDE=LONG|QTY=2|TYPE=LIMIT|ENTRY=21000|STOP=20980|TARGET=21040", 3);
Feed("STATUS=PENDING|SYMBOL=MNQ|SIDE=LONG|QTY=2|TYPE=LIMIT|ENTRY=21000|STOP=20980|TARGET=21040", 4);
Check("working order", events.Last().Type == "ORDER_WORKING");
var open = "STATUS=OPEN|SYMBOL=MNQ|SIDE=LONG|QTY=2|ENTRY=21000|CURRENT={0}|STOP={1}|TARGET=21040|PNL={2}";
Feed(string.Format(open, 21001, 20980, 4), 10);
Feed(string.Format(open, 21002, 20980, 8), 11);
Check("entry confirmed", events.Last(e => e.Type == "ENTRY").Price == 21000);
Check("trade remembers prep time", life.OpenTrade?.PreparedAt == T(1));
Feed(string.Format(open, 21020, 20980, 80), 20);
Feed(string.Format(open, 20990, 20980, -40), 30);
Feed(string.Format(open, 21010, 21000, 40), 40);
Check("one stop flicker is ignored", !events.Any(e => e.Type == "STOP_MOVED"));
Feed(string.Format(open, 21012, 21000, 48), 41);
Check("stop move confirmed", events.Count(e => e.Type == "STOP_MOVED") == 1 && events.Last().StopPrice == 21000);
Feed(string.Format(open, 21030, 21000, 120), 60);
Feed("STATUS=FLAT|EVIDENCE=POSITIONS_EMPTY", 61);
Check("single flat read does not exit", !events.Any(e => e.Type == "EXIT"));
Feed("STATUS=FLAT|EVIDENCE=POSITIONS_EMPTY", 62);
var exit = events.Last();
Check("exit confirmed", exit.Type == "EXIT");
Check("screen exit leaves fill price unverified", exit.Price is null && Equals(exit.Payload["lastObservedMarketPrice"], 21030d));
Check("screen exit preserves open pnl evidence without claiming realized pnl",
    !exit.Payload.ContainsKey("realizedPnl") && Equals(exit.Payload["lastObservedOpenPnl"], 120d));
Check("mfe tracked", Equals(exit.Payload["mfePrice"], 21030d));
Check("mae tracked", Equals(exit.Payload["maePrice"], 20990d));
Check("initial stop preserved", Equals(exit.Payload["initialStop"], 20980d));
Check("no open trade after exit", life.OpenTrade is null);
Check("all events share one trade id", events.Where(e => e.TradeId is not null).Select(e => e.TradeId).Distinct().Count() == 1);

// ---- Trade note ----
var closedTrade = life.LastClosedTrade!;
var note = TradeNotes.Render(closedTrade, events);
Check("note has frontmatter id", note.Contains($"trade_id: \"{closedTrade.Id}\""));
Check("note does not infer a realized R multiple", !note.Contains("result_r: 1.5"));
closedTrade.ExitPrice = 21030;
Check("note R multiple uses a confirmed price", TradeNotes.Render(closedTrade, events).Contains("result_r: 1.5"));
Check("note timeline lists stop move", note.Contains("**STOP MOVED** stop → 21000"));
Check("note file name is filesystem safe", !TradeNotes.FileName(closedTrade).Contains(':'));

// ---- Cancel ----
var cancelLife = new TradeLifecycle { DevicePrefix = "test" };
var cancelEvents = new List<JournalEvent>();
foreach (var (line, s) in new[] { ("STATUS=PREPARING|SYMBOL=MNQ|SIDE=SHORT", 0.0), ("STATUS=PREPARING|SYMBOL=MNQ|SIDE=SHORT", 1), ("STATUS=FLAT", 2), ("STATUS=FLAT", 3) })
    cancelEvents.AddRange(cancelLife.Observe(R(line, s)));
Check("cancel recorded", cancelEvents.Select(e => e.Type).SequenceEqual(new[] { "PREPARING", "ORDER_CANCELLED" }), string.Join(",", cancelEvents.Select(e => e.Type)));

// ---- Reversal ----
var rev = new TradeLifecycle { DevicePrefix = "test" };
var revEvents = new List<JournalEvent>();
foreach (var (line, s) in new[] {
    ("STATUS=OPEN|SYMBOL=MNQ|SIDE=LONG|QTY=1|ENTRY=100|CURRENT=101", 0.0), ("STATUS=OPEN|SYMBOL=MNQ|SIDE=LONG|QTY=1|ENTRY=100|CURRENT=101", 1),
    ("STATUS=OPEN|SYMBOL=MNQ|SIDE=SHORT|QTY=1|ENTRY=99|CURRENT=99", 2), ("STATUS=OPEN|SYMBOL=MNQ|SIDE=SHORT|QTY=1|ENTRY=99|CURRENT=98", 3) })
    revEvents.AddRange(rev.Observe(R(line, s)));
Check("two opposite reads do not reverse a confirmed position", revEvents.Select(e => e.Type).SequenceEqual(new[] { "ENTRY" }), string.Join(",", revEvents.Select(e => e.Type)));
for (var k = 4; k < 4 + TradeLifecycle.ReversalConfirmReads; k++) revEvents.AddRange(rev.Observe(R("STATUS=OPEN|SYMBOL=MNQ|SIDE=SHORT|QTY=1|ENTRY=99|CURRENT=98|EVIDENCE=POSITION_SIGNED", k)));
Check("sustained reversal closes then opens", revEvents.Select(e => e.Type).SequenceEqual(new[] { "ENTRY", "EXIT", "ENTRY" }), string.Join(",", revEvents.Select(e => e.Type)));

// ---- Held position (real Nov 30 MNQ long): exit orders misread as a new SHORT never close it ----
var hold = new TradeLifecycle { DevicePrefix = "test" };
var holdEvents = new List<JournalEvent>();
void H(string line, double s) => holdEvents.AddRange(hold.Observe(R(line, s)));
var longRead = "STATUS=OPEN|SYMBOL=MNQ|SIDE=LONG|QTY=1|ENTRY=27060.75|CURRENT={0}|STOP=26936|TARGET=27299.75|PNL={1}";
H(string.Format(longRead, 27067.75, 14), 0); H(string.Format(longRead, 27067.75, 14), 1);
for (var k = 2; k < 12; k++) H("STATUS=PREPARING|SYMBOL=NQ|SIDE=SHORT|TYPE=LIMIT|ENTRY=27299.75|STOP=27036.5", k);
H("STATUS=PENDING|SYMBOL=MNQ|SIDE=SHORT|QTY=1|TYPE=LIMIT|ENTRY=27299.75", 12); H("STATUS=PENDING|SYMBOL=MNQ|SIDE=SHORT|QTY=1|TYPE=LIMIT|ENTRY=27299.75", 13);
Check("misreads never close a held position", holdEvents.Where(e => e.Type != "PROTECTIVE_ORDERS").Select(e => e.Type).SequenceEqual(new[] { "ENTRY" }) && hold.ConfirmedStatus == "OPEN", string.Join(",", holdEvents.Select(e => e.Type)));
Check("misreads are flagged uncertain", hold.UncertainReads == 12, hold.UncertainReads.ToString());
var shown = hold.Display(R("STATUS=PREPARING|SYMBOL=NQ|SIDE=SHORT|ENTRY=27299.75", 14), T(14));
Check("display keeps the confirmed long", shown is { Status: "OPEN", Side: "LONG", Entry: 27060.75, Stop: 26936, Target: 27299.75, Quantity: 1, Pnl: 14 }, shown?.ToString());
Check("held canonical says uncertain", hold.HeldCanonical(T(14))?.Contains("SIDE=LONG") == true && hold.HeldCanonical(T(14))!.Contains("HELD=UNCERTAIN"), hold.HeldCanonical(T(14)));
H(string.Format(longRead, 27080.75, 40), 15);
Check("good read clears uncertainty and updates P&L", hold.UncertainReads == 0 && hold.Display(null, T(15))?.Pnl == 40);
H("STATUS=FLAT|EVIDENCE=POSITIONS_EMPTY", 20); H("STATUS=FLAT|EVIDENCE=POSITIONS_EMPTY", 21);
Check("only a confirmed flat closes it, once", holdEvents.Where(e => e.Type != "PROTECTIVE_ORDERS").Select(e => e.Type).SequenceEqual(new[] { "ENTRY", "EXIT" }) && hold.HeldCanonical(T(22)) is null, string.Join(",", holdEvents.Select(e => e.Type)));

// Nov 30 regression. The retained screenshot contains 299.05 near the right
// edge and the journal accepted it as size. The exact originating OCR row is unknown.
var integrity = new TradeLifecycle();
var integrityEvents = new List<JournalEvent>();
void I(string fields, double sec) => integrityEvents.AddRange(integrity.Observe(R(fields, sec)));
const string positionRead = "STATUS=OPEN|SYMBOL=MNQ|SIDE=LONG|ENTRY=27019.50";
I(positionRead + "|QTY=1|CURRENT=27096.75|PNL=154.5", 0);
I(positionRead + "|QTY=1|CURRENT=27096.75|PNL=154.5", 1);
I(positionRead + "|QTY=299.05|PNL=99999", 2);
I(positionRead + "|QTY=299.05|PNL=99999", 3);
Check("fractional size quarantines its pnl and does not alter the position", integrity.OpenTrade is { Quantity: 1, LastPnl: 154.5 }
    && !integrityEvents.Any(e => e.Type == "SIZE_CHANGED"));
Check("price and pnl carry original observation times through incomplete reads",
    integrity.Display(null, T(5)) is { CurrentAt: var priceAt, PnlAt: var pnlAt } && priceAt == T(1) && pnlAt == T(1));
I(positionRead + "|QTY=3|QTY_SOURCE=BRACKET", 4);
I(positionRead + "|QTY=3|QTY_SOURCE=BRACKET", 5);
Check("protective order size cannot change position quantity", integrity.OpenTrade?.Quantity == 1);
I(positionRead + "|QTY=3|STOP=26910.50", 6);
I(positionRead + "|QTY=3|STOP=27084.50", 7);
Check("legitimate size addition across a stop edit is retained", integrity.OpenTrade?.Quantity == 3);
I(positionRead + "|QTY=2|CURRENT=27096.10|TARGETS=27284.25:1;27300:1", 8);
I(positionRead + "|QTY=2|CURRENT=27096.10|TARGETS=27284.25:1;27300:1", 9);
Check("legitimate reduction and independently sized targets survive",
    integrity.OpenTrade?.Quantity == 2 && integrity.Display(null, T(9))?.Targets?.Count == 2);
I(positionRead + "|QTY=2|CURRENT=27000.00|PNL=90", 8);
Check("older and off-tick readings cannot overwrite held market price", integrity.OpenTrade?.LastCurrent == 27096.75);
I("STATUS=PREPARING|SYMBOL=MNQ|SIDE=SHORT|QTY=2", 10);
Check("protective order activity preserves one continuous position", integrity.OpenTrade is { Side: "LONG" }
    && integrityEvents.Count(e => e.Type == "ENTRY") == 1);
Check("price in quantity field is never promoted", R(positionRead + "|QTY=27019.50", 11) is { Quantity: null, QuantityRejected: true });
Check("pending order price remains tick-aligned while averaged fills can be between ticks",
    R("STATUS=PENDING|SYMBOL=MNQ|SIDE=LONG|QTY=2|ENTRY=27019.625", 11).Entry is null
    && R("STATUS=OPEN|SYMBOL=MNQ|SIDE=LONG|QTY=2|ENTRY=27019.625", 11).Entry == 27019.625);

// ---- Outbox ----
var tmp = Path.Combine(Path.GetTempPath(), "jarvis-core-tests-" + Guid.NewGuid().ToString("N"));
var lifecycleStore = new TradeJournalStore(Path.Combine(tmp, "lifecycle"));
var acrossRestart = new TradeLifecycle { Scope = "test-account" };
const string overnight = "STATUS=OPEN|SYMBOL=MNQ|CONTRACT=MNQZ2026|SIDE=LONG|QTY=3|ENTRY=27019.50|STOP=26910.50|STOPS=26910.50:2;26905.50:1|TARGETS=27284.25:1;27300:2";
acrossRestart.Observe(R(overnight, 0));
var original = acrossRestart.Observe(R(overnight, 1));
var originalId = acrossRestart.OpenTrade!.Id;
var originalTarget = acrossRestart.OpenTrade.ProtectiveOrders.Single(order => order.Role == "TARGET" && order.Quantity == 2).LocalId;
Check("multiple protective stops have separate local identities", acrossRestart.OpenTrade.ProtectiveOrders.Count(order => order.Role == "STOP") == 2);
lifecycleStore.SaveCheckpoint(new(acrossRestart.Checkpoint(), original, original, new()));
lifecycleStore.Append(original);
lifecycleStore.Append(lifecycleStore.LoadCheckpoint()!.PendingWrites);
Check("interrupted journal append is idempotent", File.ReadLines(lifecycleStore.EventsPath).Count() == original.Count);
var resumed = new TradeLifecycle { Scope = "test-account" };
Check("checkpoint restores the same trade and refuses the wrong account",
    resumed.Restore(lifecycleStore.LoadCheckpoint()!.Lifecycle) && resumed.OpenTrade?.Id == originalId
    && !new TradeLifecycle { Scope = "other-account" }.Restore(lifecycleStore.LoadCheckpoint()!.Lifecycle));
var resumedPhase = new PhaseTracker();
resumedPhase.RestoreOpen(resumed.OpenTrade!.OpenedAt);
Check("restart resumes trade in progress without a fresh fill", resumedPhase.Phase == ObserverPhases.TradeInProgress);
var resumedEvents = new List<JournalEvent>();
void O(string sample, double seconds) => resumedEvents.AddRange(resumed.Observe(R(sample, seconds)));
const int twoDays = 2 * 86400;
O(overnight, twoDays);
O(overnight.Replace("MNQZ2026", "MNQH2027").Replace("LONG", "SHORT"), twoDays + 1);
O("STATUS=FLAT|EVIDENCE=CHART_EMPTY", twoDays + 2);
O("STATUS=FLAT|EVIDENCE=CHART_EMPTY", twoDays + 3);
Check("overnight and different-contract reads keep the same open trade", resumed.OpenTrade?.Id == originalId && resumedEvents.Count == 0);
var reduced = overnight.Replace("QTY=3", "QTY=2").Replace("27284.25:1;", "");
O(reduced, twoDays + 4);
O(reduced, twoDays + 5);
Check("partial reduction retains the remaining target and leaves unseen order status unknown",
    resumed.OpenTrade?.Id == originalId && resumed.OpenTrade.Quantity == 2
    && resumed.OpenTrade.ProtectiveOrders.Any(order => order.LocalId == originalTarget && order.Visible)
    && resumed.OpenTrade.ProtectiveOrders.Any(order => order.Role == "TARGET" && order.Quantity == 1 && !order.Visible));
O("STATUS=FLAT|EVIDENCE=POSITIONS_EMPTY", twoDays + 6);
Check("single empty-position sample does not close a held trade", resumed.OpenTrade?.Id == originalId);
O("STATUS=FLAT|EVIDENCE=CHART_EMPTY", twoDays + 7);
O("STATUS=FLAT|EVIDENCE=POSITIONS_EMPTY", twoDays + 8);
O("STATUS=FLAT|EVIDENCE=POSITIONS_EMPTY", twoDays + 9);
O(overnight, twoDays + 5);
var confirmedExit = resumedEvents.Single(e => e.Type == "EXIT");
Check("genuine exit closes the continuous ID once without inventing fill or pnl",
    resumed.OpenTrade is null && confirmedExit.TradeId == originalId && confirmedExit.Price is null
    && confirmedExit.Pnl is null && !resumedEvents.Any(e => e.Type == "ENTRY"));
Check("empty panel text is precise and can coexist with a working order",
    InstrumentCatalog.ExplicitlyEmptyPositions(new[] { "tab | Positions (0)", "order | Sell 1 MNQ limit" })
    && !InstrumentCatalog.ExplicitlyEmptyPositions(new[] { "tab | Positions (0)", "button | Close position" })
    && !InstrumentCatalog.ExplicitlyEmptyPositions(new[] { "help | Show no open positions example" }));
var working = new TradeLifecycle();
const string pending = "STATUS=PENDING|SYMBOL=MNQ|SIDE=LONG|QTY=1|ENTRY=27019.50";
working.Observe(R(pending, 0));
working.Observe(R(pending, 1));
working.Observe(R("STATUS=FLAT|EVIDENCE=CHART_EMPTY", 2));
working.Observe(R("STATUS=FLAT|EVIDENCE=CHART_EMPTY", 3));
Check("disappearing working entry does not establish cancellation", working.ConfirmedStatus == "PENDING");
Check("unrelated order cancellation cannot clear the working entry",
    working.WorkingCancellationCanonical("order | Sell 1 MNQZ2026 @ 27,019.50 Limit - Canceled") is null);
var explicitCancel = working.WorkingCancellationCanonical("order | Buy 1 MNQZ2026 @ 27,019.50 Limit - Canceled");
Check("matching explicit cancellation clears working entry without an executed trade",
    explicitCancel is not null && working.Observe(ExecutionRead.Parse(explicitCancel, T(4))!).Count == 0
    && working.Observe(ExecutionRead.Parse(explicitCancel, T(5))!).Single().Type == "ORDER_CANCELLED"
    && working.OpenTrade is null);
var now = t0;
var outbox = new OutboxQueue(Path.Combine(tmp, "outbox"), () => now);
outbox.Enqueue("a", "{\"n\":1}");
now = now.AddMilliseconds(1);
outbox.Enqueue("b", "{\"n\":2}");
outbox.Enqueue("b", "{\"n\":2}");
Check("outbox dedupes ids", outbox.Count == 2);
var due = outbox.TakeDue(10);
Check("outbox fifo", due.Count == 2 && due[0].Json.Contains("1"));
outbox.Fail(new[] { due[0].File });
Check("failed item backs off", outbox.TakeDue(10).Count == 1);
now = now.AddMinutes(10);
Check("failed item retried later", outbox.TakeDue(10).Count == 2);
outbox.Ack(due.Select(d => d.File));
Check("ack removes", outbox.Count == 0);
var reopened = new OutboxQueue(Path.Combine(tmp, "outbox"), () => now);
reopened.Enqueue("c", "{}");
Check("outbox survives restart", new OutboxQueue(Path.Combine(tmp, "outbox"), () => now).Count == 1);

var journalOutbox = new OutboxQueue(Path.Combine(tmp, "journal-ack"), () => now);
const string oldEvent = """{"id":"historical","at":"2026-11-30T15:00:00Z"}""";
const string newEvent = """{"id":"new","at":"2026-12-02T15:00:00Z"}""";
const string rejectedEvent = """{"id":"rejected","at":"2026-12-02T15:01:00Z"}""";
var activation = DateTimeOffset.Parse("2026-12-02T00:00:00Z");
journalOutbox.Enqueue("historical", oldEvent);
journalOutbox.Enqueue("new", newEvent);
journalOutbox.Enqueue("rejected", rejectedEvent);
var eligible = journalOutbox.TakeDue(50, json => OutboxQueue.IsAtOrAfter(json, "at", activation));
Check("historical items excluded from automatic delivery", eligible.Count == 2);
Check("legacy or malformed success never removes evidence",
    journalOutbox.AcknowledgeEvents(eligible, """{"ok":true,"accepted":["new"]}""") == 0
    && journalOutbox.Count == 3);
now = now.AddMinutes(6);
eligible = journalOutbox.TakeDue(50, json => OutboxQueue.IsAtOrAfter(json, "at", activation));
const string partialReceipt = """{"ok":true,"journalProtocol":2,"accepted":["new","unknown"]}""";
Check("partial receipt removes only the explicitly acknowledged item",
    journalOutbox.AcknowledgeEvents(eligible, partialReceipt) == 1 && journalOutbox.Count == 2);
Check("repeated receipt is harmless", journalOutbox.AcknowledgeEvents(eligible, partialReceipt) == 1 && journalOutbox.Count == 2);
now = now.AddMinutes(6);
Check("interrupted delivery retains the rejected and historical evidence",
    new OutboxQueue(Path.Combine(tmp, "journal-ack"), () => now).TakeDue(50)
        .Select(item => item.Json).ToHashSet().SetEquals(new[] { oldEvent, rejectedEvent }));
const string frameReceipt = """{"ok":true,"journalProtocol":2,"tradeId":"trade","capturedAt":"2026-12-02T15:00:00.123Z"}""";
Check("frame receipt matches trade and capture time",
    OutboxQueue.ConfirmsFrame(frameReceipt, "trade", DateTimeOffset.Parse("2026-12-02T15:00:00.1234567Z"))
    && !OutboxQueue.ConfirmsFrame(frameReceipt, "other", DateTimeOffset.Parse("2026-12-02T15:00:00.123Z"))
    && !OutboxQueue.ConfirmsFrame(frameReceipt, "trade", DateTimeOffset.Parse("2026-12-02T15:00:00.1229999Z")));

// ---- Frame store ----
var clock = t0.AddMinutes(60);
var frames = new FrameStore(Path.Combine(tmp, "store"), () => clock) { RollingMinutes = 45 };
for (var i = 0; i < 70 * 60; i += 5) frames.Save(new byte[] { 1, 2, 3 }, t0.AddSeconds(i - 600));
frames.Pin(t0.AddMinutes(2));
frames.Cleanup();
var oldest = Directory.GetFiles(frames.RollingDir).Select(FrameStore.ParseTime).Min();
Check("pin keeps pre-entry frames older than the rolling window", oldest is not null && oldest <= t0.AddMinutes(2) && oldest >= t0.AddMinutes(2).AddSeconds(-5), oldest?.ToString("O"));
frames.SetPin(null);
frames.Cleanup();
oldest = Directory.GetFiles(frames.RollingDir).Select(FrameStore.ParseTime).Min();
Check("unpinned rolling window trimmed to 45 min", oldest >= clock.AddMinutes(-45), oldest?.ToString("O"));
Check("context keeps one frame per minute", Directory.GetFiles(frames.ContextDir, "*.jpg", SearchOption.AllDirectories).Length is >= 69 and <= 71);
var bundle = frames.BundleTrade("test:trade/1", clock.AddMinutes(-20), clock.AddMinutes(-5),
    new List<JournalEvent> { new() { Type = "ENTRY", At = clock.AddMinutes(-15) }, new() { Type = "EXIT", At = clock.AddMinutes(-6) } }, "{}");
Check("bundle folder is safe", Path.GetFileName(bundle.Folder) == "test_trade_1");
Check("bundle has key frames", bundle.KeyFrames.Count is > 2 and <= 40, bundle.KeyFrames.Count.ToString());
Check("bundle copied frames", Directory.GetFiles(Path.Combine(bundle.Folder, "frames")).Length > 0);

// ---- Ledger ----
var ledgerPath = Path.Combine(tmp, "ledger.json");
var ledger = new CommandLedger(ledgerPath);
Check("first sighting executes", ledger.TryBegin("cmd1", out _));
Check("second sighting does not", !ledger.TryBegin("cmd1", out var running) && running?.State == "RUNNING");
ledger.Complete("cmd1", "{\"ok\":true}");
var restarted = new CommandLedger(ledgerPath);
Check("ledger survives restart", !restarted.TryBegin("cmd1", out var done) && done?.ResultJson == "{\"ok\":true}");

// ---- Vault bridge ----
var vault = Path.Combine(tmp, "vault");
Directory.CreateDirectory(Path.Combine(vault, ".obsidian"));
Directory.CreateDirectory(Path.Combine(vault, "Trading"));
File.WriteAllText(Path.Combine(vault, "Trading", "plan.md"), "my plan");
File.WriteAllText(Path.Combine(vault, ".obsidian", "app.md"), "config");
Check("unsafe paths rejected", VaultBridge.SafeRelative("../evil.md") is null && VaultBridge.SafeRelative(".obsidian/x.md") is null && VaultBridge.SafeRelative("a/b.txt") is null);
Check("safe path normalized", VaultBridge.SafeRelative("Daily\\2026-10-05.md") == "Daily/2026-10-05.md");
Check("writes changed notes", VaultBridge.WriteManaged(vault, new[] { ("Daily/today.md", "generated v1") }) == 1);
var managed = Path.Combine(vault, "JARVIS", "Daily", "today.md");
Check("managed notes live under JARVIS/", File.Exists(managed));
File.AppendAllText(managed, "\nDwight's own line\n");
Check("unchanged content is not rewritten", VaultBridge.WriteManaged(vault, new[] { ("Daily/today.md", "generated v1") }) == 0);
VaultBridge.WriteManaged(vault, new[] { ("JARVIS/Daily/today.md", "generated v2") });
var text = File.ReadAllText(managed);
Check("regeneration replaces only the marked block", text.Contains("generated v2") && !text.Contains("generated v1") && text.Contains("Dwight's own line"), text);
Check("cannot escape the JARVIS folder", VaultBridge.WriteManaged(vault, new[] { ("../../outside.md", "x") }) == 0 && !File.Exists(Path.Combine(tmp, "outside.md")));
var changedNotes = VaultBridge.ScanChanged(vault, DateTime.MinValue, Array.Empty<string>());
Check("index scan skips .obsidian and JARVIS", changedNotes.Count == 1 && changedNotes[0].Path == "Trading/plan.md", string.Join(",", changedNotes.Select(n => n.Path)));
Check("index scan respects folder allowlist", VaultBridge.ScanChanged(vault, DateTime.MinValue, new[] { "Daily" }).Count == 0);
var tradeNote = TradeNotes.RenderGenerated(closedTrade, events);
Check("generated trade note excludes the review questions", !tradeNote.Contains("Why I took it") && TradeNotes.Template().Contains("Why I took it"));

// ---- Plugin-free Obsidian command bridge ----
Check("direct WRITE verifies the managed file",
    ObsidianDirectBridge.Execute(vault, "WRITE", "00 Inbox/JARVIS Cloud Bridge Test.md", "unified connection", null).Contains("verified"));
Check("direct LIST sees the bridged note",
    ObsidianDirectBridge.Execute(vault, "LIST", null, null, null).Contains("JARVIS Cloud Bridge Test.md"));
Check("direct READ returns managed note content",
    ObsidianDirectBridge.Execute(vault, "READ", "00 Inbox/JARVIS Cloud Bridge Test.md", null, null).Contains("unified connection"));
Check("direct SEARCH locates the bridged note",
    ObsidianDirectBridge.Execute(vault, "SEARCH", null, null, "unified connection").Contains("JARVIS Cloud Bridge Test.md"));
Check("direct writes preserve authored notes outside generated markers",
    ObsidianDirectBridge.Execute(vault, "WRITE", "Daily/today.md", "generated v3", null).Contains("verified") &&
    File.ReadAllText(managed).Contains("Dwight's own line"));
var traversalRejected = false;
try { ObsidianDirectBridge.Execute(vault, "WRITE", "../escape.md", "bad", null); }
catch (InvalidOperationException) { traversalRejected = true; }
Check("direct WRITE rejects traversal", traversalRejected);
Check("direct bridge never writes outside JARVIS", !File.Exists(Path.Combine(vault, "00 Inbox", "JARVIS Cloud Bridge Test.md")));

ReaderTests.Run(Check);

// Server address: https anywhere; plain http only to this PC.
Check("server: local http allowed", ServerAddress.IsAllowed(new Uri("http://localhost:3000")));
Check("server: loopback IP http allowed", ServerAddress.IsAllowed(new Uri("http://127.0.0.1:3000")));
Check("server: https allowed", ServerAddress.IsAllowed(new Uri("https://example.com")));
Check("server: LAN http rejected", !ServerAddress.IsAllowed(new Uri("http://10.0.0.73:3000")));
Check("server: internet http rejected", !ServerAddress.IsAllowed(new Uri("http://example.com")));
Check("server: other schemes rejected", !ServerAddress.IsAllowed(new Uri("ftp://localhost")));

try { Directory.Delete(tmp, true); } catch { }
Console.WriteLine($"Observer core tests: {passed} passed, {failures} failed");
return failures == 0 ? 0 : 1;
