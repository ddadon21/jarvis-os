using System.Globalization;

namespace JarvisObserver;

/// <summary>
/// Order-reader, phase and diagnostics fixtures. Layouts are OCR rows modelled on
/// TradingView Desktop (the MYM and NQ position layouts are taken from real
/// screenshots). Platform-neutral: runs on Linux and Windows CI.
/// </summary>
internal static class ReaderTests
{
    private sealed record Instrument(string Root, double Price, double Tick, string Description);

    // The eight mandatory acceptance instruments, plus prices in their real formats.
    private static readonly Instrument[] Mandatory =
    {
        new("NQ", 21345.25, 0.25, "E-mini Nasdaq-100 Futures"),
        new("MNQ", 21345.25, 0.25, "Micro E-mini Nasdaq-100 Index Futures"),
        new("ES", 5950.25, 0.25, "E-mini S&P 500 Futures"),
        new("MES", 5950.25, 0.25, "Micro E-mini S&P 500 Index Futures"),
        new("YM", 42350, 1, "E-mini Dow ($5) Futures"),
        new("MYM", 42350, 1, "Micro E-mini Dow Jones Industrial Average Index Futures"),
        new("GC", 2650.4, 0.1, "Gold Futures"),
        new("MGC", 2650.4, 0.1, "Micro Gold Futures"),
    };

    public static void Run(Action<string, bool, string?> check)
    {
        void Check(string name, bool ok, string? detail = null) => check(name, ok, detail);
        string P(double value) => value.ToString(value % 1 == 0 ? "#,0" : "#,0.0#", CultureInfo.InvariantCulture);
        string F(double value) => value.ToString("0.####", CultureInfo.InvariantCulture);

        Dictionary<string, string> Read(List<OcrRow> rows, (double, double)? pointer, string? title = null)
        {
            var anchor = ExecutionParser.FindActiveOrderAnchor(rows, pointer);
            var scoped = ExecutionParser.ScopeToOrderPane(rows, anchor);
            var text = ExecutionParser.TryBuildExecution(scoped, title) ?? ExecutionParser.TryBuildPreparation(scoped, title);
            return text is null ? new() : Fields(text);
        }

        // Background chart text so a scan counts as a healthy surface (≥15 rows).
        List<OcrRow> Chart(Instrument i, double x = 40, double width = 1800)
        {
            var rows = new List<OcrRow>
            {
                new(i.Description + " · 5 · CME", x, 90, 520, 14),
                new(i.Root + "1!, 5", x, 116, 90, 14),
                new("Last: " + P(i.Price), x, 140, 140, 14),
            };
            // Toolbar and time-axis text (no prices, so nothing competes with order labels).
            foreach (var (text, k) in new[] { "Indicators", "Alert", "Replay", "Trade", "09:30", "09:45", "10:00", "10:15", "10:30", "10:45", "11:00", "11:15", "11:30", "11:45" }.Select((t, k) => (t, k)))
                rows.Add(new(text, x + 60 + k * 60, k < 4 ? 60 : 980, 50, 14));
            return rows;
        }

        // ---- A visible order is never cleared by unreadable scans (real Tradovate layout) ----
        {
            var ym = Mandatory.First(m => m.Root == "YM");
            var parser = new ExecutionParser();
            var t0 = new DateTime(2026, 11, 27, 23, 33, 40, DateTimeKind.Utc);
            // Rows as Windows OCR split them on a real YM draft: "Buy" alone, "1 Limit",
            // bracket chips with a divider, price axis labels cut to "50,".
            var visible = Chart(ym);
            visible.Add(new("Buy", 1274, 502, 28, 16));
            visible.Add(new("1 Limit", 1356, 502, 60, 11));
            visible.Add(new("1 | +650.00", 1311, 432, 80, 14));
            visible.Add(new("• 1 | -400.00USD", 1297, 543, 120, 15));
            visible.Add(new("50,", 1530, 502, 19, 14));
            var markers = ExecutionParser.HasOrderMarkers(visible);
            Check("order markers recognized on the real layout", markers);
            var flats = Enumerable.Range(0, 10)
                .Select(k => parser.Canonical(visible, t0.AddMilliseconds(700 * k), "YM"))
                .Count(c => c?.Contains("STATUS=FLAT") == true);
            Check("visible order never reads FLAT", flats == 0, $"{flats} FLAT reads");
            var clean = Chart(ym);
            Check("clean chart has no order markers", !ExecutionParser.HasOrderMarkers(clean));
            var afterCancel = Enumerable.Range(10, ExecutionParser.ClearScansAfterOrder).Select(k => parser.Canonical(clean, t0.AddMilliseconds(700 * k), "YM")).ToList();
            Check("chart without the order clears", afterCancel.Any(c => c?.Contains("STATUS=FLAT") == true), string.Join(" | ", afterCancel));
        }

        // ---- Real misreads from Dwight's PC (Observer 1.1.6 history, 2026-11-27) ----
        {
            Check("numerals: space after comma", ExecutionParser.NormalizeNumerals("50, 752") == "50,752");
            Check("numerals: period read for thousands comma", ExecutionParser.NormalizeNumerals("50.752") == "50,752");
            Check("numerals: B read for 8", ExecutionParser.NormalizeNumerals("50, 75B") == "50,758");
            Check("numerals: O read for 0", ExecutionParser.NormalizeNumerals("-730.OOUS").StartsWith("-730.00"));
            Check("numerals: real 3-decimal prices untouched", ExecutionParser.NormalizeNumerals("151.234") == "151.234");
            Check("numerals: words untouched", ExecutionParser.NormalizeNumerals("2 L Limit") == "2 L Limit" && ExecutionParser.NormalizeNumerals("1h 4h IY 5Y") == "1h 4h IY 5Y");

            OcrRow Blue(string t, double x, double y, double w) => new(t, x, y, w, 14) { MarkerColor = "BLUE" };
            OcrRow Red(string t, double x, double y, double w) => new(t, x, y, w, 14) { MarkerColor = "RED" };
            var ym = Mandatory.First(m => m.Root == "YM");
            var t = new DateTime(2026, 11, 28, 0, 24, 26, DateTimeKind.Utc);

            // 19:24:26 - a 2-lot YM buy limit on screen, read as "2 L Limit", entry "50, 752" / "50.752",
            // no "Buy" word and no bracket chips. 1.1.6 reported FLAT here.
            var flatMoment = Chart(ym);
            flatMoment.AddRange(new[]
            {
                Blue("2 L Limit", 1355.7, 407.6, 60.6), Blue("2", 1355.7, 407.6, 6.6), new("L", 1372.2, 407.6, 0.9, 14),
                Blue("Limit", 1383, 408, 33), Blue("50, 752", 1529.9, 407.6, 43.1), Blue("50,", 1529.9, 408, 18.5),
                Blue("50.752", 1530, 408, 43), Blue("752", 1550.7, 407.6, 22.2),
                new("50,700", 1529, 448, 48, 14), Red("50,655", 1530, 484, 43), new("50,600", 1529, 527, 48, 14),
            });
            Check("real order label with misread divider counts as an order", ExecutionParser.HasOrderMarkers(flatMoment));
            var parser = new ExecutionParser();
            var reads = Enumerable.Range(0, 12).Select(k => parser.Canonical(flatMoment, t.AddMilliseconds(700 * k), "YM")).ToList();
            Check("real 2-lot order never reads FLAT", reads.All(r => r?.Contains("STATUS=FLAT") != true), string.Join(" | ", reads));
            var first = reads[0] is null ? new() : Fields(reads[0]!);
            Check("real 2-lot order read from its own line", first.GetValueOrDefault("QTY") == "2" && first.GetValueOrDefault("TYPE") == "LIMIT" &&
                first.GetValueOrDefault("ENTRY") == "50752" && first.GetValueOrDefault("SIDE") == "LONG" && first.GetValueOrDefault("SYMBOL") == "YM", Dump(first));

            // 19:23:52 - same order with its stop chip; entry "50, 758" / "50, 75B" was left blank by 1.1.6.
            var entryMoment = Chart(ym);
            entryMoment.AddRange(new[]
            {
                Blue("2 Limit", 1355.7, 402.4, 60.6), Blue("Limit", 1382.7, 402.4, 33.6), Blue("Buy", 1276.2, 402.8, 24.6),
                Blue("2", 1355.7, 402.8, 6.6), Blue("50, 758", 1529.9, 402.8, 43.5), Blue("50, 75B", 1530, 403, 43),
                Blue("50,", 1530, 403, 18), Blue("758", 1550.7, 402.8, 22.7),
                Red("-730.00usb", 1333, 458.7, 77.2), Red(".2", 1283.7, 460.6, 23.7), Red("-730.OOUS", 1333, 461, 69),
                Red("50,685", 1530, 461, 43), new("50,650", 1529, 488, 43, 14),
            });
            var e = Fields(new ExecutionParser().Canonical(entryMoment, t, "YM") ?? "X|");
            Check("real garbled entry price is read", e.GetValueOrDefault("ENTRY") == "50758", Dump(e));
            Check("real garbled-USD stop chip is read", e.GetValueOrDefault("STOP") == "50685", Dump(e));
            Check("real order side and size", e.GetValueOrDefault("SIDE") == "LONG" && e.GetValueOrDefault("QTY") == "2", Dump(e));
            Check("risk dollars read from the real garbled stop chip", e.GetValueOrDefault("RISK") == "730", Dump(e));
        }

        // ---- Real right-click menu (19:24:08) is not a submitted order ----
        {
            var ym = Mandatory.First(m => m.Root == "YM");
            var menu = Chart(ym);
            menu.AddRange(new OcrRow[]
            {
                new("Add alert on YMI! at 50,752", 1152, 447, 219, 14), new("Alt + A", 1447.5, 449.8, 44.5, 14),
                new("Buy 1 YMZ2026 @ 50,752 limit", 1153, 503, 234, 14), new("Alt + Shift + B", 1399, 506, 92, 14),
                new("Sell 1 YMZ2026 @ 50,752 limit", 1152, 543, 235, 14), new("Alt + Shift + S", 1400, 546, 91, 14),
                new("Add order on YMI! at 50,752...", 1152, 583, 237, 14), new("Shift + T", 1435.8, 585.8, 55.8, 14),
                new("50,747", 1530, 412, 44, 14), new("50,700", 1529, 448, 48, 14),
            });
            var reading = new ExecutionParser().Canonical(menu, new DateTime(2026, 11, 28, 0, 24, 8, DateTimeKind.Utc), "YM");
            Check("right-click menu is never read as an order", reading is null || reading.Contains("STATUS=FLAT"), reading);
        }

        // ---- Steady readings: kept fields, impossible quantities, new order starts fresh ----
        {
            var p = new ExecutionParser();
            var t = new DateTime(2026, 11, 27, 23, 55, 0, DateTimeKind.Utc);
            const string full = "JARVIS_OCR_EXECUTION|STATUS=PREPARING|SIDE=SHORT|QTY=1|TYPE=STOP|SYMBOL=NQ|ENTRY=26367.25|CURRENT=|STOP=26584|TARGET=25672.25";
            const string partial = "JARVIS_OCR_EXECUTION|STATUS=PREPARING|SIDE=SHORT|QTY=26367.25|TYPE=STOP|SYMBOL=NQ|ENTRY=26367.25|CURRENT=|STOP=|TARGET=";
            p.Stabilize(full, t);
            var kept = Fields(p.Stabilize(partial, t.AddSeconds(3)));
            Check("stop and target kept while a scan misses them", kept.GetValueOrDefault("STOP") == "26584" && kept.GetValueOrDefault("TARGET") == "25672.25", Dump(kept));
            Check("quantity equal to the entry price is rejected, last good quantity kept", kept.GetValueOrDefault("QTY") == "1", Dump(kept));
            var stale = Fields(p.Stabilize(partial, t.AddSeconds(3 + 20)));
            Check("kept fields expire", stale.GetValueOrDefault("STOP") == "", Dump(stale));
            var fresh = new ExecutionParser();
            var alone = Fields(fresh.Stabilize(partial, t));
            Check("impossible quantity becomes blank, never a price", alone.GetValueOrDefault("QTY") == "", Dump(alone));
            Check("huge quantity rejected", Fields(fresh.Stabilize(full.Replace("QTY=1", "QTY=50731"), t)).GetValueOrDefault("QTY") == "");
            var other = new ExecutionParser();
            other.Stabilize(full, t);
            var newOrder = Fields(other.Stabilize(partial.Replace("SIDE=SHORT", "SIDE=LONG"), t.AddSeconds(1)));
            Check("a different side is a new order: nothing carried", newOrder.GetValueOrDefault("STOP") == "", Dump(newOrder));
        }

        // ---- Mandatory instruments: draft, dragged draft, pending, long fill, short fill, cancel ----
        foreach (var i in Mandatory)
        {
            foreach (var buy in new[] { true, false })
            {
                var entry = i.Price - (buy ? 20 : -20) * i.Tick;
                var stop = buy ? entry - 40 * i.Tick : entry + 40 * i.Tick;
                var target = buy ? entry + 80 * i.Tick : entry - 80 * i.Tick;
                var side = buy ? "LONG" : "SHORT";
                var label = $"{i.Root} {side}";

                // 1. On-chart draft before submission (preview widget with bracket chips).
                var draft = Chart(i);
                draft.Add(new((buy ? "Buy" : "Sell") + " 2 Limit x", 550, 500, 120, 14));
                draft.Add(new(P(entry), 1750, 500, 70, 14));
                draft.Add(new("2 - 500.00 USD x", 1300, buy ? 560 : 440, 120, 14));
                draft.Add(new(P(stop), 1750, buy ? 560 : 440, 70, 14));
                draft.Add(new("2 + 1,000.00 USD x", 1300, buy ? 380 : 620, 130, 14));
                draft.Add(new(P(target), 1750, buy ? 380 : 620, 70, 14));
                var d = Read(draft, (600, 500));
                Check($"draft status {label}", d.GetValueOrDefault("STATUS") == "PREPARING", Dump(d));
                Check($"draft chart {label}", d.GetValueOrDefault("SYMBOL") == i.Root && d.GetValueOrDefault("SIDE") == side &&
                    d.GetValueOrDefault("QTY") == "2" && d.GetValueOrDefault("TYPE") == "LIMIT" && d.GetValueOrDefault("ENTRY") == F(entry) &&
                    d.GetValueOrDefault("CURRENT") == F(i.Price) && d.GetValueOrDefault("STOP") == F(stop) && d.GetValueOrDefault("TARGET") == F(target), Dump(d));

                // 2. Order being dragged from the "+" widget: no Buy/Sell row yet, only the
                //    hover tooltip, quantity and type editors. Fields fill in as they appear.
                var drag = Chart(i);
                drag.Add(new($"Add order on {i.Root}1! at {P(entry)}", 520, 470, 260, 14));
                drag.Add(new("change order quantity", 520, 500, 150, 14));
                drag.Add(new("3", 690, 500, 12, 14));
                drag.Add(new("change order type", 520, 530, 130, 14));
                drag.Add(new("Stop", 690, 530, 40, 14));
                var g = Read(drag, (560, 500));
                Check($"dragged draft {label}", g.GetValueOrDefault("STATUS") == "PREPARING" && g.GetValueOrDefault("SYMBOL") == i.Root &&
                    g.GetValueOrDefault("QTY") == "3" && g.GetValueOrDefault("TYPE") == "STOP" && g.GetValueOrDefault("ENTRY") == F(entry) &&
                    g.GetValueOrDefault("CURRENT") == F(i.Price), Dump(g));

                // 3. Submitted working order: chart label plus TradingView's full order text.
                var pending = Chart(i);
                pending.Add(new((buy ? "Buy" : "Sell") + " 1 Limit x", 550, 500, 120, 14));
                pending.Add(new(P(entry), 1750, 500, 70, 14));
                pending.Add(new($"{(buy ? "Buy" : "Sell")} 1 {i.Root}Z2026 @ {P(entry)} limit", 60, 900, 320, 14));
                pending.Add(new("1 -250.00 USD x", 1300, buy ? 560 : 440, 120, 14));
                pending.Add(new(P(stop), 1750, buy ? 560 : 440, 70, 14));
                pending.Add(new("1 +500.00 USD x", 1300, buy ? 380 : 620, 120, 14));
                pending.Add(new(P(target), 1750, buy ? 380 : 620, 70, 14));
                var w = Read(pending, (600, 500));
                Check($"pending {label}", w.GetValueOrDefault("STATUS") == "PENDING" && w.GetValueOrDefault("SYMBOL") == i.Root &&
                    w.GetValueOrDefault("SIDE") == side && w.GetValueOrDefault("QTY") == "1" && w.GetValueOrDefault("TYPE") == "LIMIT" &&
                    w.GetValueOrDefault("ENTRY") == F(entry) && w.GetValueOrDefault("STOP") == F(stop) && w.GetValueOrDefault("TARGET") == F(target), Dump(w));
            }

            // 4. Filled long (real MYM layout): exits as "1 Sell Limit/Stop", one money chip.
            {
                var entry = i.Price - 10 * i.Tick;
                var stop = entry - 30 * i.Tick;
                var target = entry + 60 * i.Tick;
                var rows = Chart(i);
                rows.Add(new("1 Sell Limit x", 1541, 300, 154, 14) { MarkerColor = "RED" });
                rows.Add(new(P(target), 1778, 296, 58, 14) { MarkerColor = "RED" });
                rows.Add(new("1 Sell Stop x", 1546, 700, 150, 14) { MarkerColor = "RED" });
                rows.Add(new(P(stop), 1778, 700, 58, 14) { MarkerColor = "RED" });
                rows.Add(new("1 +69.50 USD x", 1524, 560, 172, 14) { MarkerColor = "BLUE" });
                rows.Add(new(P(entry), 1778, 560, 58, 14) { MarkerColor = "BLUE" });
                var o = Read(rows, (1500, 560));
                Check($"filled long {i.Root}", o.GetValueOrDefault("STATUS") == "OPEN" && o.GetValueOrDefault("SYMBOL") == i.Root &&
                    o.GetValueOrDefault("SIDE") == "LONG" && o.GetValueOrDefault("QTY") == "1" && o.GetValueOrDefault("ENTRY") == F(entry) &&
                    o.GetValueOrDefault("CURRENT") == F(i.Price) && o.GetValueOrDefault("STOP") == F(stop) && o.GetValueOrDefault("TARGET") == F(target) &&
                    o.GetValueOrDefault("TYPE") == "", Dump(o));
            }

            // 5. Filled short (real NQ layout): signed "-1" position chip, USD-only bracket chips.
            {
                var entry = i.Price + 10 * i.Tick;
                var stop = entry + 30 * i.Tick;
                var target = entry - 60 * i.Tick;
                var rows = Chart(i);
                rows.Add(new("1 -1,175.00 USD x", 1280, 300, 170, 14));
                rows.Add(new(P(stop), 1510, 300, 78, 14));
                rows.Add(new("-1 +620.00 USD x", 1280, 460, 175, 14) { MarkerColor = "RED" });
                rows.Add(new(P(entry), 1510, 460, 78, 14) { MarkerColor = "RED" });
                rows.Add(new("1 +1,575.00 USD x", 1280, 640, 170, 14));
                rows.Add(new(P(target), 1510, 640, 78, 14));
                var o = Read(rows, (1350, 460));
                Check($"filled short {i.Root}", o.GetValueOrDefault("STATUS") == "OPEN" && o.GetValueOrDefault("SYMBOL") == i.Root &&
                    o.GetValueOrDefault("SIDE") == "SHORT" && o.GetValueOrDefault("ENTRY") == F(entry) && o.GetValueOrDefault("STOP") == F(stop) &&
                    o.GetValueOrDefault("TARGET") == F(target) && o.GetValueOrDefault("PNL") == "620", Dump(o));
            }

            // 6. Cancel: ClearScansAfterOrder clean scans clear a working order to FLAT, back-dated to the first.
            {
                var parser = new ExecutionParser();
                var t = new DateTime(2026, 10, 6, 14, 0, 0, DateTimeKind.Utc);
                var pending = Chart(i);
                pending.Add(new("Buy 1 Limit x", 550, 500, 120, 14));
                pending.Add(new(P(i.Price - 5), 1750, 500, 70, 14));
                pending.Add(new($"Buy 1 {i.Root}Z2026 @ {P(i.Price - 5)} limit", 60, 900, 320, 14));
                var first = parser.Canonical(pending, t);
                var n = ExecutionParser.ClearScansAfterOrder;
                var cleans = Enumerable.Range(1, n).Select(k => parser.Canonical(Chart(i), t.AddMilliseconds(700 * k))).ToList();
                Check($"cancel {i.Root}", first?.Contains("STATUS=PENDING") == true && cleans.Take(n - 1).All(c => c is null) && cleans[n - 1]?.Contains("STATUS=FLAT") == true,
                    $"{first} | {string.Join(" | ", cleans)}");
                var flat = ExecutionRead.Parse(cleans[n - 1], t.AddMilliseconds(700 * n));
                Check($"cancel back-dated {i.Root}", flat?.At == t.AddMilliseconds(700), flat?.At.ToString("o"));
            }
        }

        // ---- Draft vs. submitted: the same chart label without TradingView's order text stays a draft ----
        {
            var i = Mandatory[1];
            var rows = Chart(i);
            rows.Add(new("Buy 1 Limit x", 550, 500, 120, 14));
            rows.Add(new(P(i.Price), 1750, 500, 70, 14));
            Check("chart label alone is not proof of submission", Read(rows, (600, 500)).GetValueOrDefault("STATUS") == "PREPARING");
            rows.Add(new("change order quantity", 520, 470, 150, 14));
            rows.Add(new($"Buy 1 {i.Root}Z2026 @ {P(i.Price)} limit", 60, 900, 320, 14));
            Check("open draft editors keep it a draft", Read(rows, (600, 500)).GetValueOrDefault("STATUS") == "PREPARING");
        }

        // ---- Split screen: the pane with the active order wins over panes, watchlist and title ----
        {
            var es = Mandatory[2];
            var mes = Mandatory[3];
            var rows = Chart(es, 40, 900);
            rows.AddRange(Chart(mes, 980, 900));
            rows.Add(new("NQ1!", 1920, 130, 50, 14));          // watchlist
            rows.Add(new("21,345.25", 1980, 130, 70, 14));
            rows.Add(new("Sell 4 Limit x", 1450, 500, 120, 14));
            rows.Add(new(P(mes.Price + 5), 1790, 500, 70, 14));
            var r = Read(rows, (1480, 500), title: "ES");
            Check("split screen: order pane symbol", r.GetValueOrDefault("SYMBOL") == "MES" && r.GetValueOrDefault("QTY") == "4" && r.GetValueOrDefault("SIDE") == "SHORT", Dump(r));

            var left = Chart(Mandatory[0], 40, 900);
            left.AddRange(Chart(Mandatory[1], 980, 900));
            left.Add(new("Buy 2 Limit x", 500, 450, 120, 14));
            left.Add(new("21,300.25", 820, 450, 70, 14));
            var l = Read(left, (1500, 300));
            Check("split screen: left-pane order with pointer elsewhere", l.GetValueOrDefault("SYMBOL") == "NQ" && l.GetValueOrDefault("QTY") == "2", Dump(l));
        }

        // ---- The ticket and the selected entry may differ from the chart header ----
        foreach (var (full, micro) in new[] { (Mandatory[6], Mandatory[7]), (Mandatory[0], Mandatory[1]) })
        {
            var draft = Chart(full);
            draft.Add(new("Change order quantity", 590, 510, 160, 14));
            draft.Add(new($"Add order on {micro.Root}Z2026 at {P(micro.Price)}", 590, 550, 270, 14));
            var prepared = Read(draft, (600, 510), title: full.Root);
            Check($"dated draft ticket outranks {full.Root} chart/title", prepared.GetValueOrDefault("SYMBOL") == micro.Root, Dump(prepared));

            var working = Chart(full);
            working.Add(new($"Sell 4 {full.Root}Z2026 @ {P(full.Price - 10 * full.Tick)} stop", 440, 620, 320, 14));
            working.Add(new($"Sell 4 {full.Root}Z2026 @ {P(full.Price + 10 * full.Tick)} limit", 440, 710, 320, 14));
            working.Add(new($"Buy 4 {micro.Root}Z2026 @ {P(micro.Price)} limit", 440, 850, 320, 14));
            var selected = Read(working, (630, 850), title: full.Root);
            Check($"selected working entry owns its contract over the first {full.Root} order", selected.GetValueOrDefault("SYMBOL") == micro.Root &&
                selected.GetValueOrDefault("SIDE") == "LONG" && selected.GetValueOrDefault("STATUS") == "PENDING", Dump(selected));
            Check($"{full.Root} protective orders are not borrowed by the {micro.Root} entry",
                selected.GetValueOrDefault("STOP") == "" && selected.GetValueOrDefault("TARGET") == "", Dump(selected));

            var position = Chart(full);
            position.Add(new($"+4 +15.00 USD {micro.Root}Z2026", 1280, 460, 210, 14));
            position.Add(new(P(micro.Price), 1510, 460, 78, 14));
            var open = Read(position, (1350, 460), title: full.Root);
            Check($"the live position row outranks {full.Root} chart/title", open.GetValueOrDefault("STATUS") == "OPEN" &&
                open.GetValueOrDefault("SYMBOL") == micro.Root && open.GetValueOrDefault("CONTRACT") == $"{micro.Root}Z2026", Dump(open));
        }

        // ---- Window title: fallback when the pane header is not readable, never over a pane header ----
        {
            var rows = new List<OcrRow>
            {
                new("ES1!", 1920, 130, 50, 14),                     // watchlist ticker above the order
                new("Buy 1 Limit x", 550, 500, 120, 14),
                new("21,345.25", 1750, 500, 70, 14),
            };
            Check("title symbol beats a watchlist ticker", Read(rows, (600, 500), title: "MNQ").GetValueOrDefault("SYMBOL") == "MNQ");
            Check("title parse continuous", InstrumentCatalog.FromWindowTitle("MNQ1! 21,345.25 ▲ +0.31% Unnamed") == "MNQ");
            Check("title parse exchange-prefixed contract", InstrumentCatalog.FromWindowTitle("CME_MINI:ESZ2026 5,950.25 ▼ −0.10%") == "ES");
            Check("title parse gold", InstrumentCatalog.FromWindowTitle("MGC1! 2,650.4 ▲") == "MGC");
            Check("title without a symbol", InstrumentCatalog.FromWindowTitle("TradingView") is null);
        }

        // ---- Broader recognition is preserved (not limited to the mandatory eight) ----
        foreach (var (root, description, price) in new[] { ("CL", "Crude Oil Futures", 71.42 * 100), ("RTY", "E-mini Russell 2000 Index Futures", 2250.1), ("M2K", "Micro E-mini Russell 2000 Index Futures", 2250.1), ("SI", "Silver Futures", 3150.5) })
        {
            var i = new Instrument(root, price, 0.1, description);
            var rows = Chart(i);
            rows.Add(new("Buy 1 Limit x", 550, 500, 120, 14));
            rows.Add(new(P(price), 1750, 500, 70, 14));
            Check($"broader instrument {root}", Read(rows, (600, 500)).GetValueOrDefault("SYMBOL") == root, Dump(Read(rows, (600, 500))));
        }
        Check("description-only header", InstrumentCatalog.FromDescription("Micro Gold Futures · 1 · COMEX") == "MGC" && InstrumentCatalog.FromDescription("Gold Futures · 1 · COMEX") == "GC");

        // ---- Position needs more negative evidence than an order (no false exits) ----
        {
            var i = Mandatory[0];
            var parser = new ExecutionParser();
            var t = new DateTime(2026, 10, 6, 15, 0, 0, DateTimeKind.Utc);
            var open = Chart(i);
            open.Add(new("-1 +620.00 USD x", 1280, 460, 175, 14));
            open.Add(new(P(i.Price), 1510, 460, 78, 14));
            var s0 = parser.Canonical(open, t);
            var n = ExecutionParser.ClearScansAfterPosition;
            var after = Enumerable.Range(1, n).Select(k => parser.Canonical(Chart(i), t.AddMilliseconds(700 * k))).ToList();
            Check("position not cleared before enough clean scans", s0?.Contains("STATUS=OPEN") == true && after.Take(n - 1).All(x => x is null), string.Join(" | ", after));
            Check("position cleared after enough clean scans", after[n - 1]?.Contains("STATUS=FLAT") == true);
            var openFields = s0 is null ? new() : Fields(s0);
            Check("an open position's own P&L line is never taken as reward", openFields.GetValueOrDefault("REWARD", "") == "", Dump(openFields));
            Check("position needs at least as much evidence as an order", ExecutionParser.ClearScansAfterPosition >= ExecutionParser.ClearScansAfterOrder);
            Check("unhealthy surface is not negative evidence", new ExecutionParser().Canonical(new List<OcrRow> { new("menu", 0, 0, 10, 10) }, t) is null);
        }

        PhaseTests(Check);
        DiagnosticsTests(Check);
        LegacyRegressions(Check);
    }

    private static void PhaseTests(Action<string, bool, string?> check)
    {
        var t0 = new DateTime(2026, 10, 6, 14, 0, 0, DateTimeKind.Utc);
        ExecutionRead R(string line, double s) => ExecutionRead.Parse("JARVIS_OCR_EXECUTION|" + line, t0.AddSeconds(s))!;
        var life = new TradeLifecycle { DevicePrefix = "phase" };
        var phase = new PhaseTracker();
        var seen = new List<string>();
        string Feed(string line, double s)
        {
            var read = R(line, s);
            life.Observe(read);
            var change = phase.Update(read, life.ConfirmedStatus, t0.AddSeconds(s));
            if (change is not null) seen.Add(change.To);
            return phase.Phase;
        }
        const string Prep = "STATUS=PREPARING|SYMBOL=MNQ|SIDE=LONG|QTY=1|TYPE=LIMIT|ENTRY=21000";
        const string Pend = "STATUS=PENDING|SYMBOL=MNQ|SIDE=LONG|QTY=1|TYPE=LIMIT|ENTRY=21000|STOP=20980|TARGET=21040";
        const string Open = "STATUS=OPEN|SYMBOL=MNQ|SIDE=LONG|QTY=1|ENTRY=21000|CURRENT=21002|STOP=20980|TARGET=21040|PNL=4";

        check("phase starts WAITING", phase.Phase == ObserverPhases.Waiting, null);
        check("draft shows on the first read", Feed(Prep, 0) == ObserverPhases.PreparingOrder, phase.Phase);
        check("working order shows on the first read", Feed(Pend, 1) == ObserverPhases.PendingOrder, phase.Phase);
        Feed(Pend, 2);
        check("single OPEN read is not a fill", Feed(Open, 3) == ObserverPhases.PendingOrder, phase.Phase);
        check("confirmed fill shows ORDER_FILLED", Feed(Open, 3.7) == ObserverPhases.OrderFilled, phase.Phase);
        check("ORDER_FILLED holds briefly", Feed(Open, 6) == ObserverPhases.OrderFilled, phase.Phase);
        check("then TRADE_IN_PROGRESS", Feed(Open, 8) == ObserverPhases.TradeInProgress, phase.Phase);
        check("hover/modify while in a trade stays TRADE_IN_PROGRESS", Feed(Prep, 9) == ObserverPhases.TradeInProgress, phase.Phase);
        Feed(Open, 10);
        check("one explicit empty panel read does not drop the trade", Feed("STATUS=FLAT|EVIDENCE=POSITIONS_EMPTY", 11) == ObserverPhases.TradeInProgress, phase.Phase);
        check("confirmed exit returns to WAITING", Feed("STATUS=FLAT|EVIDENCE=POSITIONS_EMPTY", 12) == ObserverPhases.Waiting, phase.Phase);
        check("phase sequence", string.Join(">", seen) == "PREPARING_ORDER>PENDING_ORDER>ORDER_FILLED>TRADE_IN_PROGRESS>WAITING", string.Join(">", seen));

        // Chart disappearance and a confirmed cancellation are separate evidence.
        Feed(Pend, 20);
        Feed(Pend, 21);
        check("chart disappearance preserves last confirmed working order", Feed("STATUS=FLAT|EVIDENCE=CHART_EMPTY", 22) == ObserverPhases.PendingOrder, phase.Phase);
        Feed("STATUS=FLAT|EVIDENCE=ENTRY_ORDER_CANCELLED", 23);
        check("confirmed cancellation clears to WAITING", Feed("STATUS=FLAT|EVIDENCE=ENTRY_ORDER_CANCELLED", 24) == ObserverPhases.Waiting, phase.Phase);

        // Time-only tick ends ORDER_FILLED even without new reads.
        var tracker = new PhaseTracker();
        tracker.Update(R(Open, 0), "OPEN", t0);
        check("tick keeps ORDER_FILLED inside the hold", tracker.Tick("OPEN", t0.AddSeconds(2)) is null && tracker.Phase == ObserverPhases.OrderFilled, tracker.Phase);
        check("tick moves to TRADE_IN_PROGRESS after the hold", tracker.Tick("OPEN", t0.AddSeconds(5))?.To == ObserverPhases.TradeInProgress, tracker.Phase);
        check("exactly five external phases", ObserverPhases.All.Length == 5 && ObserverPhases.All.Distinct().Count() == 5, null);
    }

    private static void DiagnosticsTests(Action<string, bool, string?> check)
    {
        var t0 = new DateTime(2026, 10, 6, 14, 0, 0, DateTimeKind.Utc);
        ExecutionRead R(string line, double s) => ExecutionRead.Parse("JARVIS_OCR_EXECUTION|" + line, t0.AddSeconds(s))!;
        var diag = new ObserverDiagnostics();
        diag.RecordRead(R("STATUS=PREPARING|SYMBOL=MES|SIDE=SHORT|QTY=1|TYPE=LIMIT|ENTRY=5950", 0), 120, "MES", t0);
        diag.RecordRead(R("STATUS=PENDING|SYMBOL=MES|SIDE=SHORT|QTY=1|TYPE=LIMIT|ENTRY=5950|CURRENT=5951|STOP=5960|TARGET=5930", 1), 80, "ES", t0.AddSeconds(1));
        diag.RecordRead(R("STATUS=FLAT", 2), 60, "ES", t0.AddSeconds(2));
        diag.RecordTransition(new PhaseTransition(ObserverPhases.Waiting, ObserverPhases.PreparingOrder, t0, t0, "MES"));
        diag.RecordTransition(new PhaseTransition(ObserverPhases.PreparingOrder, ObserverPhases.Waiting, t0.AddSeconds(1.7), t0.AddSeconds(2.4), "MES"));
        diag.RecordTransition(new PhaseTransition(ObserverPhases.Waiting, ObserverPhases.PendingOrder, t0.AddSeconds(10), t0.AddSeconds(10), "MES"));
        diag.RecordTransition(new PhaseTransition(ObserverPhases.PendingOrder, ObserverPhases.Waiting, t0.AddSeconds(10.5), t0.AddSeconds(11), "MES"));
        diag.RecordFill("MES", t0.AddSeconds(20), t0.AddSeconds(21.3));
        diag.RecordExit("MES", t0.AddSeconds(20), t0.AddSeconds(25));
        var snap = diag.Snapshot("test", t0.AddSeconds(30));
        check("diagnostics read count and latency", snap.Reads == 3 && snap.ActiveReads == 2 && snap.ReadMsP50 == 80 && snap.ReadMsP95 == 120, System.Text.Json.JsonSerializer.Serialize(snap));
        check("missing-field rate", snap.MissingFieldRate["stop"] == 0.5 && snap.MissingFieldRate["symbol"] == 0, null);
        check("wrong-symbol proxy against window title", snap.TitleComparableReads == 2 && snap.WrongSymbolRate == 0.5, null);
        check("cancel-clear latency from last order scan", snap.CancelClears == 2 && snap.CancelClearMsP50 == 1400, $"{snap.CancelClearMsP50}");
        check("blip order counted as suspect", snap.SuspectedFalseOrderEvents == 1, null);
        check("sub-10s trade counted as suspect", snap.SuspectedFalseTrades == 1, null);
        check("fill confirmation latency", snap.FillConfirmMsP50 == 1300, $"{snap.FillConfirmMsP50}");
        check("per-symbol stats", snap.PerSymbol["MES"].Episodes == 2 && snap.PerSymbol["MES"].CompleteReads == 1 && snap.PerSymbol["MES"].Fills == 1, null);
    }

    /// <summary>Scenarios from the previous reflection-based test project, unchanged in intent.</summary>
    private static void LegacyRegressions(Action<string, bool, string?> check)
    {
        Dictionary<string, string> Read(List<OcrRow> rows, (double, double) pointer)
        {
            var anchor = ExecutionParser.FindActiveOrderAnchor(rows, pointer);
            var scoped = ExecutionParser.ScopeToOrderPane(rows, anchor);
            var text = ExecutionParser.TryBuildExecution(scoped) ?? ExecutionParser.TryBuildPreparation(scoped);
            return text is null ? new() : Fields(text);
        }
        OcrRow Row(string text, double x, double y, double w = 120, double h = 14) => new(text, x, y, w, h);
        OcrRow Colored(string text, double x, double y, string color, double w = 120) => new(text, x, y, w, 14) { MarkerColor = color };

        foreach (var symbol in new[] { "NQ", "MNQ", "YM", "MYM", "ES", "MES", "GC", "MGC" })
            foreach (var action in new[] { "Buy", "Sell" })
            {
                var fraction = symbol is "YM" or "MYM" ? "" : symbol is "GC" or "MGC" ? ".2" : ".25";
                var rows = new List<OcrRow>
                {
                    Row(symbol + "1!, 10", 40, 150), Row("Last: 3,005" + fraction, 40, 180),
                    Row(action + " 10 Limit x", 550, 500), Row("3,000" + fraction, 820, 500, 70),
                    Row("10 - 500.00 USD x", 550, 550), Row((action == "Buy" ? "2,975" : "3,025") + fraction, 820, 550, 70),
                    Row("10 + 1,000.00 USD x", 550, 400), Row((action == "Buy" ? "3,050" : "2,950") + fraction, 820, 400, 70),
                };
                var r = Read(rows, (600, 500));
                check($"legacy draft {symbol} {action}", r.GetValueOrDefault("STATUS") == "PREPARING" && r.GetValueOrDefault("SYMBOL") == symbol &&
                    r.GetValueOrDefault("SIDE") == (action == "Buy" ? "LONG" : "SHORT") && r.GetValueOrDefault("QTY") == "10" && r.GetValueOrDefault("TYPE") == "LIMIT" &&
                    r.GetValueOrDefault("ENTRY") == "3000" + fraction && r.GetValueOrDefault("CURRENT") == "3005" + fraction &&
                    r.GetValueOrDefault("STOP") == (action == "Buy" ? "2975" : "3025") + fraction
                    && r.GetValueOrDefault("TARGET") == (action == "Buy" ? "3050" : "2950") + fraction, Dump(r));
            }

        var split = new List<OcrRow> { Row("NQ1!, 10", 40, 150), Row("MNQ1!, 10", 960, 150), Row("Buy 2 Limit x", 500, 450), Row("29,000.25", 820, 450), Row("Sell 8 Limit x", 1440, 500), Row("29,733.75", 1800, 500) };
        var active = Read(split, (1460, 500));
        check("legacy split", active.GetValueOrDefault("SYMBOL") == "MNQ" && active.GetValueOrDefault("QTY") == "8" && active.GetValueOrDefault("SIDE") == "SHORT", Dump(active));

        var live = new List<OcrRow>
        {
            Row("Micro E-mini Dow Jones Industrial Average Index Futures", 940, 90, 720),
            Colored("1 Sell Limit x", 1541, 154, "RED", 154), Colored("52,571", 1778, 150, "RED", 58),
            Colored("1 Sell Stop x", 1546, 573, "RED", 150), Row("52,304", 1778, 573, 58), Colored("52,303", 1778, 593, "RED", 58),
            Colored("1 +69.50 USD x", 1524, 665, "BLUE", 172), Colored("52,244", 1778, 665, "BLUE", 58),
            Row("MYMZ2026", 1695, 449, 77), Colored("52,383", 1778, 449, "BLUE", 58),
        };
        var position = Read(live, (1300, 650));
        check("legacy live MYM", position.GetValueOrDefault("STATUS") == "OPEN" && position.GetValueOrDefault("SYMBOL") == "MYM" && position.GetValueOrDefault("SIDE") == "LONG" &&
            position.GetValueOrDefault("QTY") == "1" && position.GetValueOrDefault("ENTRY") == "52244" && position.GetValueOrDefault("CURRENT") == "52383" &&
            position.GetValueOrDefault("STOP") == "52303" && position.GetValueOrDefault("TARGET") == "52571" && position.GetValueOrDefault("PNL") == "69.5" &&
            position.GetValueOrDefault("TYPE") == "", Dump(position));
        live.RemoveAt(6);
        var noPosition = ExecutionParser.TryBuildExecution(live);
        check("legacy exits alone never fabricate a fill", noPosition is null || !noPosition.Contains("STATUS=OPEN"), noPosition);

        // Real MNQ long (Dwight, Nov 30): exit chips "1 | Sell limit/stop", position chip "1 | +14.00 USD" beside MNQZ2026.
        // OCR variants: divider read as | or I, glued USD, contract label on the chip line, quantity boxes missing or separate.
        foreach (var (chip, sellLimit, sellStop) in new[] {
            ("1 +14.00 USD", "1 Sell limit", "1 Sell stop"),
            ("1 | +14.00 USD", "1 | Sell limit", "1 | Sell stop"),
            ("1 +14.00USD", "1 Sell limit", "1 Sell stop"),
            ("1 +14.00 USD MNQZ2026", "1 Sell limit", "1 Sell stop"),
            ("+14.00 USD", "Sell limit", "Sell stop"),
            ("+14.00 USD ", "Sell limit ", "Sell stop "),
            ("1 I +14.00 USD", "1 I Sell limit", "1 I Sell stop"),
        })
        {
            var mnq = new List<OcrRow>
            {
                Row("Micro E-mini Nasdaq-100 Index Futures · 30 · CME", 160, 60, 620),
                Row("O27,036.50 H27,075.00 L27,036.25 C27,067.75 +30.75 (+0.11%) Vol6.28K", 930, 120, 620),
                Row("27,068.50", 355, 115, 110), Row("BUY", 385, 140, 40),
                Row("Kill Zones", 120, 160, 100),
                Colored(sellLimit, 1490, 555, "RED", 110), Colored("27,299.75", 1690, 565, "RED", 78), Row("27,300.00", 1690, 543, 78),
                Colored(chip, 1470, 905, "BLUE", 110), Row("MNQZ2026", 1595, 895, 70), Colored("27,060.75", 1675, 937, "BLUE", 78),
                Row("High", 1635, 870, 30), Row("27,084.50", 1680, 872, 70), Row("27,067.75", 1680, 895, 70), Row("25:23", 1680, 913, 40),
                Colored(sellStop, 1470, 1083, "RED", 100), Colored("26,936.00", 1660, 1080, "RED", 78),
                Row("27,000.00", 1675, 990, 70), Row("27,121.50", 1675, 820, 70),
            };
            if (chip.EndsWith(' ')) { mnq.Add(Colored("1", 1452, 905, "BLUE", 12)); mnq.Add(Colored("1", 1472, 555, "RED", 12)); mnq.Add(Colored("1", 1452, 1083, "RED", 12)); }
            foreach (var (t, k) in new[] { "12:00", "25", "26", "09:00", "27", "29", "03:00", "Dec" }.Select((t, k) => (t, k))) mnq.Add(Row(t, 140 + k * 140, 1330));
            var raw = ExecutionParser.TryBuildExecution(mnq, "MNQ1!") ?? ExecutionParser.TryBuildPreparation(mnq, "MNQ1!");
            var f = raw is null ? new() : Fields(raw);
            var expectedQuantity = chip == "+14.00 USD" ? "" : "1";
            check("real MNQ long: " + chip.Trim(), f.GetValueOrDefault("STATUS") == "OPEN" && f.GetValueOrDefault("SIDE") == "LONG" && f.GetValueOrDefault("SYMBOL") == "MNQ" &&
                f.GetValueOrDefault("QTY") == expectedQuantity && f.GetValueOrDefault("ENTRY") == "27060.75" && f.GetValueOrDefault("STOP") == "26936" &&
                f.GetValueOrDefault("TARGET") == "27299.75" && f.GetValueOrDefault("PNL") == "14", raw);
        }

        var signedShort = new List<OcrRow>
        {
            Row("NASDAQ 100 E-mini Futures · 5 · CME", 920, 90, 620), Row("NQ1!, 5", 940, 116, 120), Row("Last: 30,609.25", 1000, 138, 140),
            Row("1 -1,175.00 USD x", 1280, 235, 170), Row("30,699.00", 1510, 235, 78),
            Colored("-1 +620.00 USD x", 1280, 390, "RED", 175), Colored("30,640.25", 1510, 390, "RED", 78),
            Row("1 +1,575.00 USD x", 1280, 555, 170), Row("30,562.75", 1510, 555, 78),
        };
        var shortPosition = Read(signedShort, (1350, 390));
        check("legacy signed NQ short", shortPosition.GetValueOrDefault("STATUS") == "OPEN" && shortPosition.GetValueOrDefault("SYMBOL") == "NQ" &&
            shortPosition.GetValueOrDefault("SIDE") == "SHORT" && shortPosition.GetValueOrDefault("QTY") == "1" && shortPosition.GetValueOrDefault("ENTRY") == "30640.25" &&
            shortPosition.GetValueOrDefault("CURRENT") == "30609.25" && shortPosition.GetValueOrDefault("STOP") == "30699" &&
            shortPosition.GetValueOrDefault("TARGET") == "30562.75" && shortPosition.GetValueOrDefault("PNL") == "620", Dump(shortPosition));
    }

    private static Dictionary<string, string> Fields(string canonical) =>
        canonical.Split('|').Skip(1).Select(part => part.Split('=', 2)).Where(p => p.Length == 2).ToDictionary(p => p[0], p => p[1]);

    private static string Dump(Dictionary<string, string> fields) => string.Join("|", fields.Select(kv => kv.Key + "=" + kv.Value));
}
