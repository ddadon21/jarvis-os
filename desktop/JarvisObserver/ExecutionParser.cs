using System.Globalization;
using System.Text.RegularExpressions;

namespace JarvisObserver;

/// <summary>One OCR text line (or word) with window-relative coordinates.</summary>
internal sealed record OcrRow(string Text, double X, double Y, double Width, double Height)
{
    public string? MarkerColor { get; init; }
}

/// <summary>
/// Futures roots the Observer recognizes. The eight acceptance instruments
/// (NQ, MNQ, ES, MES, YM, MYM, GC, MGC) are not special-cased: every root here
/// goes through the same header, contract-code and price-marker paths.
/// </summary>
internal static class InstrumentCatalog
{
    public static bool ExplicitlyEmptyPositions(IEnumerable<string> text)
    {
        var fields = text.SelectMany(line => line.Split('|')).Select(field => field.Trim()).ToArray();
        return fields.Any(field => Regex.IsMatch(field, @"^(?:no (?:open )?positions[.!]?|positions\s*\(\s*0\s*\))$", RegexOptions.IgnoreCase))
            && !fields.Any(field => Regex.IsMatch(field,
                @"^(?:close position\b|positions\s*\(\s*[1-9]\d*\s*\)|disconnected$|connection lost$|connect broker$)",
                RegexOptions.IgnoreCase));
    }

    public static double? Quantity(double? value) =>
        value is double size && size >= 1 && size <= 1000 && Math.Truncate(size) == size ? size : null;

    public static double? Price(string? symbol, double? value, double? averageQuantity = null)
    {
        var tick = symbol switch
        {
            "MNQ" or "NQ" or "MES" or "ES" => 0.25,
            "MYM" or "YM" => 1,
            "M2K" or "RTY" or "MGC" or "GC" => 0.1,
            "CL" or "MCL" => 0.01,
            _ => 0,
        };
        if (value is not double price || !double.IsFinite(price) || Math.Abs(price) > 1_000_000
            || (price <= 0 && symbol is not ("CL" or "MCL"))) return null;
        // Other recognized contracts can still be observed. Their prices do not feed calculated dollars.
        if (tick == 0) return symbol is not null && RootSet.Contains(symbol) ? price : null;
        var size = Quantity(averageQuantity) ?? 1;
        var step = tick / size;
        return Math.Abs(price - Math.Round(price / step) * step) <= (size > 1 ? 0.005000001 : 0.00000001) ? price : null;
    }

    public static readonly string[] Roots =
    {
        "MNQ", "NQ", "MES", "ES", "MYM", "YM", "M2K", "RTY", "MGC", "GC",
        "MCL", "CL", "SIL", "SI", "HG", "ZB", "ZN", "ZF", "ZT",
    };

    private static readonly HashSet<string> RootSet = new(Roots, StringComparer.OrdinalIgnoreCase);

    /// <summary>Longest roots first so MNQ is tried before NQ inside an alternation.</summary>
    public static readonly string RootAlternation = string.Join("|", Roots.OrderByDescending(r => r.Length).Select(Regex.Escape));

    /// <summary>Chart-pane header: "MNQ1!, 5", "MNQZ2026, 5" or a futures description line.</summary>
    public static readonly Regex PaneHeader = new(
        @"(?:E.?mini|Micro).*?(?:Futures|CME|CBOT|COMEX|NYMEX)" +
        @"|(?:Gold|Dow|Crude|Silver|Copper|Russell|Nasdaq|Treasury).*?Futures" +
        $@"|\b(?:{RootAlternation})(?:[12]!|[FGHJKMNQUVXZ]\d{{2,4}})\s*,",
        RegexOptions.IgnoreCase | RegexOptions.Compiled);

    /// <summary>Right-axis current-price marker label such as "MYMZ2026".</summary>
    public static readonly Regex ContractMarker = new(
        $@"^(?:{RootAlternation})[FGHJKMNQUVXZ]\d{{2,4}}(?:\s|$)",
        RegexOptions.IgnoreCase | RegexOptions.Compiled);

    public static string? NormalizeTicker(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return null;
        var symbol = Regex.Replace(raw.ToUpperInvariant(), @"[^A-Z0-9!]", "");
        if (RootSet.Contains(symbol)) return symbol;
        // Continuous contracts and common OCR confusions: NQ1!, NQ1, NQI!, NQI.
        var root = Regex.Replace(symbol, @"(?:[12I]!?|!)$", "");
        return RootSet.Contains(root) ? root.ToUpperInvariant() : null;
    }

    /// <summary>"MNQZ2026" → MNQ, "NQ1!" → NQ.</summary>
    public static string? NormalizeContractRoot(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return null;
        var symbol = Regex.Replace(raw.ToUpperInvariant(), @"[^A-Z0-9!]", "");
        var contract = Regex.Match(symbol, $@"^({RootAlternation})[FGHJKMNQUVXZ]\d{{2,4}}$");
        if (contract.Success) return contract.Groups[1].Value;
        return NormalizeTicker(symbol);
    }

    /// <summary>
    /// TradingView Desktop puts the focused chart's symbol first in the window
    /// title ("MNQ1! 21,345.25 ▲ +0.31% …"). Independent of OCR, so it is both a
    /// fallback and a cross-check for wrong-symbol diagnostics.
    /// </summary>
    public static string? FromWindowTitle(string? title)
    {
        if (string.IsNullOrWhiteSpace(title)) return null;
        var first = title.Trim().Split(new[] { ' ', '\t', '·', '|' }, StringSplitOptions.RemoveEmptyEntries).FirstOrDefault();
        if (first is null) return null;
        if (first.Contains(':')) first = first[(first.IndexOf(':') + 1)..];
        return NormalizeContractRoot(first);
    }

    /// <summary>Description-based recognition, used only on chart header text.</summary>
    public static string? FromDescription(string text)
    {
        if (Regex.IsMatch(text, @"Micro.*Nasdaq", RegexOptions.IgnoreCase)) return "MNQ";
        if (Regex.IsMatch(text, @"Nasdaq.*100|E-?mini.*Nasdaq", RegexOptions.IgnoreCase)) return "NQ";
        if (Regex.IsMatch(text, @"Micro.*S\s*&?\s*P", RegexOptions.IgnoreCase)) return "MES";
        if (Regex.IsMatch(text, @"E-?mini.*S\s*&?\s*P", RegexOptions.IgnoreCase)) return "ES";
        if (Regex.IsMatch(text, @"Micro.*Dow", RegexOptions.IgnoreCase)) return "MYM";
        if (Regex.IsMatch(text, @"(?:E-?mini|Mini).*Dow", RegexOptions.IgnoreCase)) return "YM";
        if (Regex.IsMatch(text, @"Micro.*Russell", RegexOptions.IgnoreCase)) return "M2K";
        if (Regex.IsMatch(text, @"Russell.*2000", RegexOptions.IgnoreCase)) return "RTY";
        if (Regex.IsMatch(text, @"Micro.*Gold", RegexOptions.IgnoreCase)) return "MGC";
        if (Regex.IsMatch(text, @"Gold.*Futures", RegexOptions.IgnoreCase)) return "GC";
        if (Regex.IsMatch(text, @"Micro.*Crude", RegexOptions.IgnoreCase)) return "MCL";
        if (Regex.IsMatch(text, @"Crude.*Oil", RegexOptions.IgnoreCase)) return "CL";
        return null;
    }
}

/// <summary>
/// Deterministic TradingView order/position reader over OCR rows. Pure logic
/// (no Windows APIs), so every fixture runs on Linux CI as well as Windows.
///
/// Output is the canonical line consumed by the journal and the server:
/// JARVIS_OCR_EXECUTION|STATUS=PREPARING|PENDING|OPEN|FLAT|SIDE|QTY|TYPE|SYMBOL|ENTRY|CURRENT|STOP|TARGET[|PNL][|SINCE]
/// </summary>
internal sealed class ExecutionParser
{
    /// <summary>
    /// Clean scans with no order before a draft/working order counts as cancelled
    /// (about 4 s). Real Windows OCR sometimes misses the faint order labels for a
    /// few scans, and a vanishing order is worse than a cancel shown a little late.
    /// </summary>
    public const int ClearScansAfterOrder = 6;
    /// <summary>A live position needs at least as much negative evidence (a false exit is worse than a slow one).</summary>
    public const int ClearScansAfterPosition = 6;
    /// <summary>How long a field read earlier for the same order is kept while later scans miss it.</summary>
    public static readonly TimeSpan StickyFieldFor = TimeSpan.FromSeconds(15);
    /// <summary>Above this a "quantity" is a misread price, not a contract or lot count.</summary>

    private static readonly string[] StickyKeys = { "SYMBOL", "SIDE", "QTY", "TYPE", "ENTRY", "STOP", "TARGET", "RISK", "REWARD" };
    private readonly Dictionary<string, (string Value, DateTime At)> _sticky = new();

    private int _missingScans;
    private string? _lastActiveStatus;
    private DateTime? _missingSince;

    /// <summary>Builds the full semantic payload for one scan: canonical line first, then the OCR rows.</summary>
    public string BuildSemantic(List<OcrRow> rows, DateTime scanAt, string? titleSymbol = null)
    {
        var output = new List<string> { "JARVIS_OCR_SURFACE|OK=1" };
        foreach (var row in rows.Take(400))
            output.Add($"JARVIS_OCR|X={Math.Round(row.X)}|Y={Math.Round(row.Y)}|W={Math.Round(row.Width)}|H={Math.Round(row.Height)}|TEXT={Sanitize(row.Text)}");

        var canonical = Canonical(rows, scanAt, titleSymbol);
        if (canonical is not null) output.Insert(0, canonical);
        return string.Join(Environment.NewLine, output);
    }

    /// <summary>The canonical execution line for one scan, or null when there is no evidence either way.</summary>
    public string? Canonical(List<OcrRow> rows, DateTime scanAt, string? titleSymbol = null)
    {
        rows = StripMenus(rows);
        var canonical = TryBuildExecution(rows, titleSymbol) ?? TryBuildPreparation(rows, titleSymbol)
            ?? TryBuildFromMarkers(rows, titleSymbol, _lastActiveStatus);
        if (canonical is not null)
        {
            _missingScans = 0;
            _missingSince = null;
            _lastActiveStatus = Field(canonical, "STATUS");
            return Stabilize(WithMoney(canonical, rows), scanAt);
        }

        // Negative evidence needs a healthy chart surface: enough text and a
        // recognizable instrument (from the pane or the window title).
        var healthy = rows.Count >= 15 && (InferSymbol(rows, null, null) is not null || titleSymbol is not null);
        if (!healthy)
        {
            _missingScans = 0;
            _missingSince = null;
            return null;
        }

        // The order's own on-chart markers are still visible, only this scan could not
        // fully read them: that is not evidence of a cancel. A draft or working order
        // stays until the chart really shows no order.
        if (HasOrderMarkers(rows))
        {
            _missingScans = 0;
            _missingSince = null;
            return null;
        }

        _missingScans++;
        _missingSince ??= scanAt;
        var needed = _lastActiveStatus == "OPEN" ? ClearScansAfterPosition : ClearScansAfterOrder;
        if (_missingScans < needed) return null;

        // Emitted continuously so a pending state confirmed by the accessibility
        // lane can still be cleared right after cancel. SINCE back-dates the
        // cancel/exit to the first scan without the order.
        _missingScans = needed;
        _lastActiveStatus = null;
        _sticky.Clear();
        return "JARVIS_OCR_EXECUTION|STATUS=FLAT|EVIDENCE=CHART_EMPTY|SINCE=" + _missingSince.Value.ToUniversalTime().ToString("o", CultureInfo.InvariantCulture);
    }

    /// <summary>
    /// On-chart order/position markers: a quantity + order type label ("1 Limit",
    /// "Buy 2 Limit x") or a bracket/position chip ("1 | -400.00USD", "2 / +650.00").
    /// Only drawn while an order or position exists.
    /// </summary>
    internal static bool HasOrderMarkers(IEnumerable<OcrRow> rows) =>
        rows.Any(row => OrderLabel.IsMatch(NormalizeNumerals(row.Text)) || IsMoneyChip(row.Text));

    /// <summary>"2 Limit", "2 | Limit", and the divider misread as a letter ("2 L Limit", "2 I Stop").</summary>
    private static readonly Regex OrderLabel = new(@"(?:^|\s)(\d+(?:\.\d+)?)\s*(?:[|/IlL!]\s*)?(Limit|Stop)\b", RegexOptions.IgnoreCase);

    /// <summary>Bracket/position chip: "1 | -400.00USD", "2 / +650.00", "-730.OOusb" (garbled USD).</summary>
    private static bool IsMoneyChip(string text)
    {
        var normalized = NormalizeNumerals(text);
        return Regex.IsMatch(normalized, @"\d+\s*[|/IlL!]\s*[+\-−]\s*\$?\d") ||
            Regex.IsMatch(normalized, @"[+\-−]\s*\$?\d[\d,]*[.,]\d{2}\s*U\s*[S5]", RegexOptions.IgnoreCase);
    }

    private static double? ChipAmount(string text)
    {
        var match = Regex.Match(NormalizeNumerals(text), @"([+\-−])\s*\$?(\d[\d,]*(?:[.,]\d{2})?)");
        if (!match.Success) return null;
        var digits = match.Groups[2].Value;
        // "1,190.00": the last comma/period before two digits is the decimal point.
        var cleaned = Regex.Replace(digits, @"[.,](\d{2})$", ".$1").Replace(",", "");
        return ParseNumber(cleaned) is { } value ? (match.Groups[1].Value == "+" ? value : -value) : null;
    }

    /// <summary>
    /// Last-resort reading built from the order line itself when the richer readers
    /// cannot parse the scan (for example the faint draft "Buy" label was not read).
    /// Quantity and type from "2 | Limit", entry from the price on the same line,
    /// stop/target from the bracket money chips, side from the label, the line colour,
    /// or the stop's position. A visible order therefore never reads as "no order".
    /// </summary>
    /// <summary>
    /// Adds RISK= and REWARD= (positive dollars) exactly as TradingView prints them on the
    /// bracket chips ("1 | -380.00 USD" / "1 | +695.00 USD"). Only qty-and-divider chips
    /// count once a position is open, so the position's own P&L line is never taken as reward.
    /// </summary>
    internal static string WithMoney(string canonical, List<OcrRow> rows)
    {
        if (Field(canonical, "RISK") is not null) return canonical;
        var open = Field(canonical, "STATUS") == "OPEN";
        var chips = rows
            .Where(row => open
                ? Regex.IsMatch(NormalizeNumerals(row.Text), @"\d+\s*[|/IlL!]\s*[+\-−]\s*\$?\d")
                : IsMoneyChip(row.Text))
            .Select(row => (row, amount: ChipAmount(row.Text)))
            .Where(item => item.amount is not null)
            .ToList();
        var label = rows.FirstOrDefault(row => OrderLabel.IsMatch(NormalizeNumerals(row.Text)));
        double? Pick(bool negative) => chips
            .Where(item => negative ? item.amount < 0 : item.amount > 0)
            .OrderBy(item => label is null ? 0 : VerticalDistance(item.row, label))
            .Select(item => (double?)Math.Abs(item.amount!.Value))
            .FirstOrDefault();
        var risk = Pick(negative: true);
        var reward = Pick(negative: false);
        return canonical + $"|RISK={Format(risk)}|REWARD={Format(reward)}";
    }

    internal static string? TryBuildFromMarkers(List<OcrRow> rows, string? titleSymbol, string? lastStatus)
    {
        var label = rows
            .Select(row => (row, match: OrderLabel.Match(NormalizeNumerals(row.Text))))
            .Where(item => item.match.Success && item.row.Y > 120)
            .OrderByDescending(item => item.row.Width)
            .FirstOrDefault();
        if (label.row is null) return null;
        var anchor = label.row;

        var quantity = ParseNumber(label.match.Groups[1].Value);
        var orderType = label.match.Groups[2].Value.ToUpperInvariant();
        var entry = FindNearestPriceWide(rows, anchor);

        double? ChipPrice(bool negative)
        {
            var chip = rows
                .Where(row => !ReferenceEquals(row, anchor) && IsMoneyChip(row.Text))
                .Select(row => (row, amount: ChipAmount(row.Text)))
                .Where(item => item.amount is not null && (negative ? item.amount < 0 : item.amount > 0))
                .Where(item => VerticalDistance(item.row, anchor) <= 400)
                .OrderBy(item => VerticalDistance(item.row, anchor))
                .Select(item => item.row)
                .FirstOrDefault();
            return chip is null ? null : FindNearestPriceWide(rows, chip);
        }
        var stop = ChipPrice(negative: true);
        var target = ChipPrice(negative: false);

        var word = rows
            .Where(row => Regex.IsMatch(row.Text.Trim(), @"^(Buy|Sell)$", RegexOptions.IgnoreCase))
            .Where(row => VerticalDistance(row, anchor) <= 12 && row.X < anchor.X && anchor.X - row.X < 260)
            .Select(row => row.Text.Trim())
            .FirstOrDefault();
        string? side =
            word is not null ? (word.Equals("Buy", StringComparison.OrdinalIgnoreCase) ? "LONG" : "SHORT") :
            entry is not null && stop is not null && stop != entry ? (stop < entry ? "LONG" : "SHORT") :
            anchor.MarkerColor == "BLUE" ? "LONG" :
            anchor.MarkerColor == "RED" ? "SHORT" : null;

        var status = lastStatus is "PENDING" or "PREPARING" ? lastStatus : "PREPARING";
        return string.Join("|", new[]
        {
            "JARVIS_OCR_EXECUTION",
            $"STATUS={status}",
            $"SIDE={side ?? ""}",
            $"QTY={quantity?.ToString(CultureInfo.InvariantCulture) ?? ""}",
            $"TYPE={orderType}",
            $"SYMBOL={InferSymbol(rows, anchor, titleSymbol) ?? ""}",
            $"ENTRY={Format(entry)}",
            "CURRENT=",
            $"STOP={Format(stop)}",
            $"TARGET={Format(target)}",
        });
    }

    /// <summary>
    /// Makes one order's reading steady across scans: an impossible quantity is
    /// dropped (blank beats wrong), and a field read earlier for the same order is
    /// kept while later scans miss it, for up to <see cref="StickyFieldFor"/>.
    /// A different symbol or side means a different order and starts fresh.
    /// </summary>
    internal string Stabilize(string canonical, DateTime scanAt)
    {
        var parts = canonical.Split('|').ToList();
        int Index(string key) => parts.FindIndex(part => part.StartsWith(key + "=", StringComparison.Ordinal));
        string Get(string key) { var i = Index(key); return i < 0 ? "" : parts[i][(key.Length + 1)..]; }
        void Put(string key, string value)
        {
            var i = Index(key);
            if (i < 0) parts.Add($"{key}={value}"); else parts[i] = $"{key}={value}";
        }

        var qty = ParseNumber(Get("QTY"));
        var entry = ParseNumber(Get("ENTRY"));
        if (qty is not null && (InstrumentCatalog.Quantity(qty) is null || (entry is not null && Math.Abs(qty.Value - entry.Value) < 0.000001)))
        {
            Put("QTY_REJECTED", Get("QTY"));
            Put("QTY", "");
        }

        bool Conflicts(string key)
        {
            var now = Get(key);
            return now.Length > 0 && _sticky.TryGetValue(key, out var before) && before.Value != now;
        }
        if (Conflicts("SYMBOL") || Conflicts("SIDE")) _sticky.Clear();

        var status = Get("STATUS");
        // The journal owns held positions. Draft/order fields must not fill missing
        // position fields or turn a carried observation into fresh evidence.
        if (status == "OPEN")
        {
            _sticky.Clear();
            return string.Join("|", parts);
        }
        foreach (var key in StickyKeys)
        {
            // After a fill TradingView drops the order type; do not carry it into the position.
            if (key == "TYPE" && status == "OPEN") continue;
            var value = Get(key);
            if (value.Length > 0)
            {
                _sticky[key] = (value, scanAt);
            }
            else if (_sticky.TryGetValue(key, out var kept) && scanAt - kept.At <= StickyFieldFor)
            {
                Put(key, kept.Value);
            }
        }
        return string.Join("|", parts);
    }

    internal static string? Field(string canonical, string key)
    {
        var match = Regex.Match(canonical, $@"(?:^|\|){Regex.Escape(key)}=([^|]*)");
        return match.Success ? match.Groups[1].Value : null;
    }

    public static OcrRow? FindActiveOrderAnchor(List<OcrRow> rows, (double X, double Y)? pointer = null)
    {
        var candidates = rows.Where(row => Regex.IsMatch(row.Text,
            @"\b(change order type|change order quantity|add order on)\b|^(Buy|Sell)\s+\d|^\d+\s+(Buy|Sell)\b|^[+−-]?\d+(?:\.\d+)?\s+[+−-].*USD|^(Buy|Sell)$",
            RegexOptions.IgnoreCase)).Where(row => row.Y > 120).ToList();
        if (candidates.Count == 0) return null;
        if (pointer is not null)
        {
            var near = candidates.OrderBy(row => Math.Abs(row.X - pointer.Value.X) + Math.Abs(row.Y - pointer.Value.Y)).First();
            if (Math.Abs(near.X - pointer.Value.X) + Math.Abs(near.Y - pointer.Value.Y) < 220) return near;
        }
        return candidates.OrderByDescending(row => Regex.IsMatch(row.Text, @"change order|add order on", RegexOptions.IgnoreCase))
            .ThenByDescending(row => row.Y).First();
    }

    /// <summary>
    /// Restricts rows to the chart pane that contains the active order. Chart
    /// headers, not browser tabs or watchlist tickers, define pane bounds.
    /// </summary>
    public static List<OcrRow> ScopeToOrderPane(List<OcrRow> rows, OcrRow? anchor)
    {
        if (anchor is null) return rows;
        var headers = rows.Where(row => InstrumentCatalog.PaneHeader.IsMatch(row.Text)).ToList();
        var header = headers.Where(row => row.X <= anchor.X + 30 && row.Y < anchor.Y)
            .OrderByDescending(row => row.Y).ThenByDescending(row => row.X).FirstOrDefault();
        if (header is null) return rows;
        var right = headers.Where(row => Math.Abs(row.Y - header.Y) < 40 && row.X > header.X + 120)
            .Select(row => row.X - 15).DefaultIfEmpty(double.MaxValue).Min();
        var bottom = headers.Where(row => Math.Abs(row.X - header.X) < 100 && row.Y > header.Y + 80)
            .Select(row => row.Y - 10).DefaultIfEmpty(double.MaxValue).Min();
        return rows.Where(row => row.X >= header.X - 40 && row.X < right && row.Y >= header.Y - 10 && row.Y < bottom).ToList();
    }

    public static List<OcrRow> MergeRows(List<OcrRow> primary, List<OcrRow> extra)
    {
        var merged = new List<OcrRow>(primary);
        foreach (var row in extra)
        {
            var duplicate = merged.Any(existing =>
                string.Equals(NormalizeText(existing.Text), NormalizeText(row.Text), StringComparison.OrdinalIgnoreCase) &&
                Math.Abs(existing.X - row.X) <= 16 &&
                Math.Abs(existing.Y - row.Y) <= 16);
            if (!duplicate) merged.Add(row);
        }
        return merged.OrderBy(row => row.Y).ThenBy(row => row.X).ToList();
    }

    public static bool IsRichCanonical(string? canonical)
    {
        if (string.IsNullOrWhiteSpace(canonical)) return false;
        if (!canonical.StartsWith("JARVIS_OCR_EXECUTION|", StringComparison.Ordinal)) return false;
        return new[] { "SYMBOL", "SIDE", "QTY", "ENTRY" }.All(key => !string.IsNullOrWhiteSpace(Field(canonical, key)));
    }

    private static string NormalizeText(string value) => Regex.Replace(value.Trim(), @"\s+", " ");

    public static string? TryBuildExecution(List<OcrRow> rows, string? titleSymbol = null)
    {
        var combinedOrders = rows
            .Where(row => !IsMenuItem(rows, row))
            .Select(ParseCombinedOrder)
            .Where(order => order is not null)
            .Cast<ReconstructedOrder>()
            .ToList();

        var reconstructed = rows
            .Where(row => Regex.IsMatch(row.Text.Trim(), @"^(Buy|Sell)$", RegexOptions.IgnoreCase))
            .Select(actionRow =>
            {
                var centerY = actionRow.Y + actionRow.Height / 2;
                var peers = rows
                    .Where(row => !ReferenceEquals(row, actionRow))
                    .Where(row => Math.Abs((row.Y + row.Height / 2) - centerY) <= Math.Max(16, actionRow.Height * 1.8))
                    .Where(row => row.X >= actionRow.X - 8 && row.X <= actionRow.X + 520)
                    .OrderBy(row => row.X)
                    .ToList();

                var quantityRow = peers
                    .Where(row => row.X >= actionRow.X + actionRow.Width - 4)
                    .FirstOrDefault(row => Regex.IsMatch(row.Text.Trim(), @"^\d+(?:\.\d+)?$"));

                var typeRow = peers
                    .Where(row => row.X >= actionRow.X + actionRow.Width - 4)
                    .FirstOrDefault(row => Regex.IsMatch(row.Text.Trim(), @"^(Limit|Stop|Market)$", RegexOptions.IgnoreCase));

                if (quantityRow is null || typeRow is null) return null;

                var quantity = ParseNumber(quantityRow.Text.Trim());
                var type = typeRow.Text.Trim().ToUpperInvariant();
                var price = FindNearestPrice(rows, typeRow, preferRight: true)
                    ?? FindNearestPrice(rows, actionRow, preferRight: true);

                return new ReconstructedOrder(
                    actionRow.Text.Trim().Equals("Buy", StringComparison.OrdinalIgnoreCase) ? "BUY" : "SELL",
                    quantity, type, price, null, null, actionRow);
            })
            .Where(order => order is not null)
            .Cast<ReconstructedOrder>()
            .ToList();

        var compact = rows.Select(row =>
        {
            var text = CleanChipText(row.Text);
            var match = Regex.Match(text, @"^(Buy|Sell)\s+(\d+(?:\.\d+)?)\s+(Limit|Stop|Market)\b", RegexOptions.IgnoreCase);
            if (!match.Success)
            {
                // "1 Sell limit", "1 | Sell stop" (TradingView exit chips), or "Sell limit" when the quantity box was not read.
                var reversed = Regex.Match(text, @"^(?:(\d+(?:\.\d+)?)\s+)?(Buy|Sell)\s+(Limit|Stop)\b", RegexOptions.IgnoreCase);
                if (!reversed.Success) return null;
                return new ReconstructedOrder(reversed.Groups[2].Value.ToUpperInvariant(),
                    reversed.Groups[1].Success ? ParseNumber(reversed.Groups[1].Value) : null,
                    reversed.Groups[3].Value.ToUpperInvariant(), FindOrderPrice(rows, row), null, null, row);
            }
            return new ReconstructedOrder(match.Groups[1].Value.ToUpperInvariant(), ParseNumber(match.Groups[2].Value),
                match.Groups[3].Value.ToUpperInvariant(), FindOrderPrice(rows, row), null, null, row);
        }).Where(order => order is not null).Cast<ReconstructedOrder>();

        reconstructed = combinedOrders
            .Concat(compact)
            .Concat(reconstructed)
            .GroupBy(order => new
            {
                order.Action,
                order.Quantity,
                order.Type,
                Price = order.Price is null ? (double?)null : Math.Round(order.Price.Value, 4),
                order.Contract,
            })
            .Select(group => group.First())
            .ToList();

        // A filled TradingView position can be visible even when the chart does not
        // expose explicit "Buy/Sell Stop/Limit" text. Detect the live position row
        // before requiring reconstructed working orders.
        var liveAnchor = FindLivePositionAnchor(rows);
        // A live position has its own quantity/P&L/close row. Exit orders alone
        // cannot prove a fill, and the exit's LIMIT/STOP is not the entry type.
        var liveSymbol = InferSymbol(rows, liveAnchor, titleSymbol);
        var live = TryBuildLivePosition(rows, reconstructed, liveSymbol);
        if (live is not null) return live;

        if (reconstructed.Count == 0) return null;

        // A live bracketed position presents as two same-side exit orders: one STOP
        // and one LIMIT, with the original opposite-side entry order gone.
        var bracket = reconstructed
            .Where(order => order.Quantity is not null)
            .GroupBy(order => new { order.Action, Quantity = order.Quantity!.Value })
            .Select(group => new
            {
                Stop = group.FirstOrDefault(order => order.Type == "STOP"),
                Limit = group.FirstOrDefault(order => order.Type == "LIMIT"),
                HasOpposite = reconstructed.Any(order => order.Action != group.Key.Action),
            })
            .FirstOrDefault(group => group.Stop is not null && group.Limit is not null && !group.HasOpposite
                && SameOrderContract(group.Stop, group.Limit));

        // Two same-side orders can be an unsubmitted bracket preview. They do not
        // establish a fill or a live position's entry/remaining size.
        if (bracket is not null) return null;

        // If an opposite-side entry is still present alongside its protective exits,
        // the position has not filled yet. Prefer that entry as the pending order.
        var bracketWithEntry = reconstructed
            .Where(order => order.Quantity is not null)
            .GroupBy(order => new { order.Action, Quantity = order.Quantity!.Value })
            .Select(group => new
            {
                Stop = group.FirstOrDefault(order => order.Type == "STOP"),
                Limit = group.FirstOrDefault(order => order.Type == "LIMIT"),
                Entry = reconstructed.FirstOrDefault(order => order.Action != group.Key.Action && order.Quantity == group.Key.Quantity),
            })
            .FirstOrDefault(group => group.Stop is not null && group.Limit is not null && group.Entry is not null
                && SameOrderContract(group.Stop, group.Limit) && SameOrderContract(group.Entry, group.Stop)
                && SameOrderContract(group.Entry, group.Limit));

        ReconstructedOrder entry;
        double? stop;
        double? target;

        if (bracketWithEntry is not null)
        {
            entry = bracketWithEntry.Entry!;
            stop = FindRiskRewardPrice(rows, entry.Anchor, negative: true) ?? bracketWithEntry.Stop!.Price;
            target = FindRiskRewardPrice(rows, entry.Anchor, negative: false) ?? bracketWithEntry.Limit!.Price;
        }
        else
        {
            var protectiveAction = combinedOrders
                .Where(order => order.Type == "STOP")
                .GroupBy(order => order.Action)
                .OrderByDescending(group => group.Count())
                .Select(group => group.Key)
                .FirstOrDefault();

            var inferredEntryAction =
                protectiveAction == "SELL" ? "BUY" :
                protectiveAction == "BUY" ? "SELL" :
                null;

            entry =
                (inferredEntryAction is not null
                    ? combinedOrders.FirstOrDefault(order =>
                        order.Action == inferredEntryAction &&
                        (order.Type == "LIMIT" || order.Type == "STOP" || order.Type == "MARKET"))
                    : null)
                ?? combinedOrders.OrderBy(order => order.Anchor.Y).FirstOrDefault()
                ?? reconstructed.OrderBy(order => order.Anchor.Y).First();

            stop = FindRiskRewardPrice(rows, entry.Anchor, negative: true);
            target = FindRiskRewardPrice(rows, entry.Anchor, negative: false);
        }

        var pendingSide = entry.Action == "BUY" ? "LONG" : "SHORT";
        // Attach the instrument to the selected entry. Other reconstructed
        // orders in the pane may name a different contract.
        var symbol = InstrumentCatalog.NormalizeContractRoot(entry.Contract) ?? InferSymbol(rows, entry.Anchor, titleSymbol);
        var hasFullOrderLine = combinedOrders.Count > 0;
        var hasDraftControls = rows.Any(row =>
            Regex.IsMatch(row.Text, @"\b(change order type|change order quantity|^quantity$)\b", RegexOptions.IgnoreCase));

        return string.Join("|", new[]
        {
            "JARVIS_OCR_EXECUTION",
            $"STATUS={(hasFullOrderLine && !hasDraftControls ? "PENDING" : "PREPARING")}",
            $"SIDE={pendingSide}",
            $"QTY={entry.Quantity?.ToString(CultureInfo.InvariantCulture) ?? ""}",
            $"TYPE={entry.Type}",
            $"SYMBOL={symbol ?? ""}",
            $"ENTRY={Format(entry.Price)}",
            $"CURRENT={Format(FindCurrentPrice(rows, symbol))}",
            $"STOP={Format(stop)}",
            $"TARGET={Format(target)}"
        });
    }

    private sealed record ReconstructedOrder(
        string Action,
        double? Quantity,
        string Type,
        double? Price,
        string? Contract,
        double? SecondaryLimitPrice,
        OcrRow Anchor);

    private static bool SameOrderContract(ReconstructedOrder first, ReconstructedOrder second) =>
        first.Contract is null || second.Contract is null
        || string.Equals(first.Contract, second.Contract, StringComparison.OrdinalIgnoreCase);

    private static OcrRow? FindLivePositionAnchor(List<OcrRow> rows)
    {
        var candidates = LiveMoneyRows(rows);
        var signedQuantity = candidates
            .Where(item => IsSigned(item.QuantityToken))
            .OrderByDescending(item => item.Row.Y)
            .FirstOrDefault();
        return signedQuantity?.Row ?? (candidates.Count == 1 ? candidates[0].Row : null);
    }

    private static bool IsSigned(string token) =>
        token.StartsWith("+", StringComparison.Ordinal) || token.StartsWith("-", StringComparison.Ordinal) || token.StartsWith("−", StringComparison.Ordinal);

    private static List<LiveMoneyRow> LiveMoneyRows(List<OcrRow> rows)
    {
        return rows.Select(row =>
        {
            var text = CleanChipText(row.Text);
            var match = Regex.Match(
                text,
                @"^([+−-]?\d+(?:\.\d+)?)\s+([+−-]?)\s*([\d,]+(?:\.\d+)?)\s+USD\b",
                RegexOptions.IgnoreCase);
            if (!match.Success)
            {
                // The quantity box was not read: "+14.00 USD". Quantity 0 = unknown, resolved from the exits.
                var bare = Regex.Match(text, @"^([+−-])\s*([\d,]+\.\d{2})\s+USD\b", RegexOptions.IgnoreCase);
                if (!bare.Success) return null;
                var amount = ParseNumber(bare.Groups[2].Value.Replace(",", ""));
                if (amount is null) return null;
                return new LiveMoneyRow(row, "", 0, bare.Groups[1].Value == "+" ? amount.Value : -amount.Value);
            }
            var signedQuantity = ParseSignedNumber(match.Groups[1].Value);
            var pnl = ParseNumber(match.Groups[3].Value.Replace(",", ""));
            if (signedQuantity is null || pnl is null) return null;
            if (match.Groups[2].Value is "-" or "−") pnl = -pnl;
            return new LiveMoneyRow(row, match.Groups[1].Value, signedQuantity.Value, pnl.Value);
        }).Where(item => item is not null).Cast<LiveMoneyRow>().ToList();
    }

    private static string? TryBuildLivePosition(List<OcrRow> rows, List<ReconstructedOrder> orders, string? symbol)
    {
        var moneyRows = LiveMoneyRows(rows);
        if (moneyRows.Count == 0) return null;

        // TradingView's filled-position chip uses a signed quantity for shorts
        // (for example "-1 +620.00 USD"). Bracket risk/reward chips keep an
        // unsigned quantity, so the signed row is the strongest position anchor.
        var signedRows = moneyRows.Where(item => IsSigned(item.QuantityToken)).ToList();

        LiveMoneyRow? position = signedRows.Count == 1
            ? signedRows[0]
            : moneyRows.Count == 1
                ? moneyRows[0]
                : null;
        if (position is null) return null;
        symbol = TickerIn(position.Row.Text) ?? symbol;
        var signed = IsSigned(position.QuantityToken);
        if (!signed && rows.Any(row => Regex.IsMatch(row.Text, @"change order quantity|change order type", RegexOptions.IgnoreCase))) return null;

        var quantity = Math.Abs(position.SignedQuantity);
        if (quantity <= 0) quantity = QuantityBoxLeftOf(rows, position.Row) ?? 0;
        var quantitySource = quantity > 0 ? "POSITION" : "BRACKET";
        if (quantity <= 0)
        {
            // Bare "+14.00 USD" chip: only a position when same-side exit orders agree on the size.
            var sizes = orders.Where(order => order.Quantity is not null).Select(order => order.Quantity!.Value).Distinct().ToList();
            var sides = orders.Select(order => order.Action).Distinct().ToList();
            if (sides.Count != 1) return null;
            if (sizes.Count == 0)
            {
                // Neither the chip nor the exits showed a size: read the exits' own quantity boxes.
                sizes = orders.Select(order => QuantityBoxLeftOf(rows, order.Anchor)).Where(q => q is not null).Select(q => q!.Value).Distinct().ToList();
            }
            var stopLimit = orders.Any(order => order.Type == "STOP") && orders.Any(order => order.Type == "LIMIT");
            if (sizes.Count == 1) quantity = sizes[0];
            else if (sizes.Count == 0 && stopLimit)
                // A bracket may corroborate a position. P&L divided by a price move
                // can amplify OCR error, so do not infer size from it.
                quantity = 0;
            else return null;
        }
        if (symbol is null) return null;
        var explicitContract = PositionContract(new[] { position.Row }, symbol);

        var exits = orders.Where(order => order.Quantity == quantity || order.Quantity is null).ToList();
        var actions = exits.Select(order => order.Action).Distinct().ToList();

        string? side = position.SignedQuantity < 0
            ? "SHORT"
            : position.QuantityToken.StartsWith("+", StringComparison.Ordinal)
                ? "LONG"
                : actions.Count == 1
                    ? (actions[0] == "SELL" ? "LONG" : "SHORT")
                    : null;
        if (side is null) return null;
        exits = orders.Where(order => order.Action == (side == "LONG" ? "SELL" : "BUY")
            && (order.Contract is null || InstrumentCatalog.NormalizeContractRoot(order.Contract) == symbol)
            && (order.Contract is null || explicitContract is null || string.Equals(order.Contract, explicitContract, StringComparison.OrdinalIgnoreCase))
            && (order.Quantity is null || (InstrumentCatalog.Quantity(order.Quantity) is double size && (quantity <= 0 || size <= quantity)))).ToList();

        var entry = FindOrderPrice(rows, position.Row);
        if (entry is null) return null;

        // In the compact chart-position widget the stop/target rows may only show
        // quantity + projected USD loss/profit. Recover those prices directly.
        var stop = exits.FirstOrDefault(order => order.Type == "STOP")?.Price
            ?? FindLiveBracketPrice(rows, position.Row, quantity, negative: true);
        var target = exits.FirstOrDefault(order => order.Type == "LIMIT")?.Price
            ?? FindLiveBracketPrice(rows, position.Row, quantity, negative: false);
        var targets = exits.Where(order => order.Type == "LIMIT" && order.Price is not null && order.Quantity is not null)
            .Select(order => $"{Format(order.Price)}:{Format(order.Quantity)}").ToArray();
        var stops = exits.Where(order => order.Type == "STOP" && order.Price is not null && order.Quantity is not null)
            .Select(order => $"{Format(order.Price)}:{Format(order.Quantity)}").ToArray();

        return string.Join("|", new[] {
            "JARVIS_OCR_EXECUTION", "STATUS=OPEN", $"SYMBOL={symbol}", $"SIDE={side}",
            $"QTY={(quantity > 0 ? Format(quantity) : "")}", $"QTY_SOURCE={quantitySource}", "TYPE=", $"ENTRY={Format(entry)}",
            $"CURRENT={Format(FindCurrentPrice(rows, symbol))}",
            $"STOP={Format(stop)}", $"STOPS={string.Join(";", stops)}",
            $"TARGET={Format(target)}", $"TARGETS={string.Join(";", targets)}", $"PNL={Format(position.Pnl)}",
            $"CONTRACT={explicitContract ?? PositionContract(rows, symbol)}", $"EVIDENCE={(signed ? "POSITION_SIGNED" : "POSITION_BRACKET")}"
        });
    }

    private static string? PositionContract(IEnumerable<OcrRow> rows, string symbol)
    {
        var contracts = rows.SelectMany(row => Regex.Matches(row.Text, $@"\b{Regex.Escape(symbol)}[FGHJKMNQUVXZ]\d{{1,4}}\b", RegexOptions.IgnoreCase)
            .Select(match => match.Value.ToUpperInvariant())).Distinct().ToArray();
        return contracts.Length == 1 ? contracts[0] : null;
    }

    private static double? FindLiveBracketPrice(List<OcrRow> rows, OcrRow positionAnchor, double quantity, bool negative)
    {
        var candidates = LiveMoneyRows(rows)
            .Where(item => !ReferenceEquals(item.Row, positionAnchor))
            .Where(item => Math.Abs(Math.Abs(item.SignedQuantity) - quantity) < 0.0001)
            .Where(item => negative ? item.Pnl < 0 : item.Pnl > 0)
            .OrderBy(item => VerticalDistance(item.Row, positionAnchor))
            .ToList();

        foreach (var candidate in candidates)
        {
            var price = FindOrderPrice(rows, candidate.Row) ?? FindNearestPriceWide(rows, candidate.Row);
            if (price is not null) return price;
        }
        return null;
    }

    /// <summary>
    /// TradingView draws the quantity in its own box ("1 | Sell limit", "1 | +14.00 USD"); OCR reads the
    /// divider as |, I, l or !, glues "USD" to the amount, and may append the contract label on the same line.
    /// </summary>
    /// <summary>Exchange dollar value of one full point per contract (CME specs).</summary>
    /// <summary>TradingView's quantity box ("1") read as a separate OCR row on the same line, just left of the chip.</summary>
    private static double? QuantityBoxLeftOf(List<OcrRow> rows, OcrRow chip)
    {
        var box = rows
            .Where(row => !ReferenceEquals(row, chip) && Regex.IsMatch(row.Text.Trim(), @"^\d{1,3}$"))
            .Where(row => VerticalDistance(row, chip) <= 10 && row.X < chip.X && chip.X - (row.X + row.Width) <= 40)
            .OrderBy(row => chip.X - (row.X + row.Width))
            .FirstOrDefault();
        return box is null ? null : ParseNumber(box.Text.Trim());
    }

    internal static string CleanChipText(string text)
    {
        var cleaned = Regex.Replace(text.Trim(), @"^[•·]\s*", "");
        cleaned = Regex.Replace(cleaned, @"^([+−-]?\d+(?:\.\d+)?)\s*[|/!]\s*", "$1 ");
        cleaned = Regex.Replace(cleaned, @"^([+−-]?\d+(?:\.\d+)?)\s+[Il]\s+(?=[+−-]|Buy|Sell)", "$1 ", RegexOptions.IgnoreCase);
        cleaned = Regex.Replace(cleaned, @"(\d)\s*USD", "$1 USD", RegexOptions.IgnoreCase);
        return Regex.Replace(cleaned, @"\s+", " ");
    }

    private static double? ParseSignedNumber(string raw)
    {
        var normalized = raw.Replace("−", "-").Replace(",", "");
        return double.TryParse(normalized, NumberStyles.Any, CultureInfo.InvariantCulture, out var value) ? value : null;
    }

    private sealed record LiveMoneyRow(OcrRow Row, string QuantityToken, double SignedQuantity, double Pnl);

    private static double? FindOrderPrice(List<OcrRow> rows, OcrRow anchor)
    {
        // Price-axis labels may be displaced slightly to avoid collisions with
        // indicator labels. Prefer the matching colored order label, not the
        // neutral indicator that happens to sit exactly at the line's height.
        if (anchor.MarkerColor is not null)
        {
            var colored = rows.Where(row => row.X > anchor.X + anchor.Width && row.MarkerColor == anchor.MarkerColor)
                .Where(row => Regex.IsMatch(row.Text.Trim(), @"^[\d,]+(?:\.\d+)?$") && VerticalDistance(row, anchor) <= 36)
                .OrderBy(row => VerticalDistance(row, anchor)).Select(row => ExtractPrice(row.Text)).FirstOrDefault(price => price is not null);
            if (colored is not null) return colored;
        }
        return FindNearestPrice(rows, anchor, true);
    }

    /// <summary>
    /// TradingView's chart right-click menu lists "Buy 1 YMZ2026 @ 50,752 limit" and
    /// "Sell 1 ..." with keyboard shortcuts beside them. Those are offers, not orders:
    /// a menu row has "Alt +"/"Shift +" on its line or an "Add alert on/Add order on" item next to it.
    /// </summary>
    /// <summary>
    /// Removes open TradingView menus before reading: every menu line ends in a
    /// keyboard shortcut ("Alt + Shift + B"), so the whole line left of it is menu
    /// text ("Buy 1 YMZ2026 @ 50,752 limit"), never an order or a price on the chart.
    /// </summary>
    internal static List<OcrRow> StripMenus(List<OcrRow> rows)
    {
        var shortcuts = rows.Where(row => Regex.IsMatch(row.Text, @"\b(Alt|Shift|Ctrl)\s*\+", RegexOptions.IgnoreCase)).ToList();
        if (shortcuts.Count == 0) return rows;
        return rows.Where(row => !shortcuts.Any(cut =>
            Math.Abs((row.Y + row.Height / 2) - (cut.Y + cut.Height / 2)) <= 8 &&
            row.X >= cut.X - 340 && row.X <= cut.X + cut.Width)).ToList();
    }

    internal static bool IsMenuItem(List<OcrRow> rows, OcrRow row) =>
        rows.Any(other => !ReferenceEquals(other, row) && Math.Abs(other.Y - row.Y) <= 8 && other.X > row.X &&
            Regex.IsMatch(other.Text, @"\b(Alt|Shift|Ctrl)\s*\+", RegexOptions.IgnoreCase)) ||
        rows.Any(other => Math.Abs(other.Y - row.Y) <= 90 && Math.Abs(other.X - row.X) <= 40 &&
            Regex.IsMatch(other.Text, @"^Add (alert|order) on\b", RegexOptions.IgnoreCase));

    private static ReconstructedOrder? ParseCombinedOrder(OcrRow row)
    {
        var match = Regex.Match(
            row.Text.Trim(),
            @"^(Buy|Sell)\s+(\d+(?:\.\d+)?)\s+([A-Z]{1,8}[A-Z0-9!]{0,10})\s+@\s+([\d,]+(?:\.\d+)?)\s+(limit|stop|market)\b(?:\s+([\d,]+(?:\.\d+)?)\s+limit\b)?",
            RegexOptions.IgnoreCase);
        if (!match.Success) return null;

        return new ReconstructedOrder(
            match.Groups[1].Value.Equals("Buy", StringComparison.OrdinalIgnoreCase) ? "BUY" : "SELL",
            ParseNumber(match.Groups[2].Value),
            match.Groups[5].Value.ToUpperInvariant(),
            ParseNumber(match.Groups[4].Value.Replace(",", "")),
            match.Groups[3].Value.ToUpperInvariant(),
            match.Groups[6].Success ? ParseNumber(match.Groups[6].Value.Replace(",", "")) : null,
            row);
    }

    public static string? TryBuildPreparation(List<OcrRow> rows, string? titleSymbol = null)
    {
        var ticketAnchor = rows
            .Where(row => Regex.IsMatch(row.Text, @"\b(change order type|change order quantity|^quantity$|stop loss|take profit)\b", RegexOptions.IgnoreCase))
            .OrderByDescending(row => row.Y)
            .FirstOrDefault();
        if (ticketAnchor is null) return null;

        var addOrder = rows
            .Select(row => Regex.Match(row.Text, @"Add order on\s+([A-Z0-9!:_ -]{2,40}?)\s+at\s+([\d,]+(?:\.\d+)?)", RegexOptions.IgnoreCase))
            .FirstOrDefault(match => match.Success);

        // The ticket's instrument outranks chart and window context. Match
        // dated contracts as well as continuous ticker labels.
        var ticketSymbol = addOrder is null ? null : TickerIn(addOrder.Groups[1].Value);
        var symbol = ticketSymbol ?? InferSymbol(rows, ticketAnchor, titleSymbol);

        var entryPrice = addOrder is not null && addOrder.Success
            ? ParseNumber(addOrder.Groups[2].Value.Replace(",", ""))
            : (double?)null;

        var quantityAnchor = rows
            .Where(row => Regex.IsMatch(row.Text, @"\b(change order quantity|^quantity$)\b", RegexOptions.IgnoreCase))
            .OrderByDescending(row => row.Y)
            .FirstOrDefault();
        var quantity = quantityAnchor is null ? null : FindNearestPlainNumber(rows, quantityAnchor, 140, 75, 1, 1000);

        var orderTypeAnchor = rows
            .Where(row => Regex.IsMatch(row.Text, @"\bchange order type\b", RegexOptions.IgnoreCase))
            .OrderByDescending(row => row.Y)
            .FirstOrDefault();
        var orderType = orderTypeAnchor is null ? null : FindNearestOrderType(rows, orderTypeAnchor);

        var stopPrice = FindRiskRewardPrice(rows, ticketAnchor, negative: true);
        var targetPrice = FindRiskRewardPrice(rows, ticketAnchor, negative: false);

        string? side = null;
        var action = rows
            .Where(row => row.Y >= ticketAnchor.Y - 180 && row.Y <= ticketAnchor.Y + 180)
            .Where(row => Regex.IsMatch(row.Text.Trim(), @"^(Buy|Sell)$", RegexOptions.IgnoreCase))
            .OrderBy(row => VerticalDistance(row, ticketAnchor))
            .FirstOrDefault();

        if (action is not null)
        {
            side = action.Text.Equals("Buy", StringComparison.OrdinalIgnoreCase) ? "LONG" : "SHORT";
        }
        else if (entryPrice is not null && stopPrice is not null && Math.Abs(entryPrice.Value - stopPrice.Value) > 0.000001)
        {
            side = stopPrice < entryPrice ? "LONG" : "SHORT";
        }

        var hasDetails =
            symbol is not null ||
            quantity is not null ||
            orderType is not null ||
            entryPrice is not null ||
            stopPrice is not null ||
            targetPrice is not null;
        if (!hasDetails) return null;

        return string.Join("|", new[]
        {
            "JARVIS_OCR_EXECUTION",
            "STATUS=PREPARING",
            $"SIDE={side ?? ""}",
            $"QTY={quantity?.ToString(CultureInfo.InvariantCulture) ?? ""}",
            $"TYPE={orderType ?? ""}",
            $"SYMBOL={symbol ?? ""}",
            $"ENTRY={Format(entryPrice)}",
            $"CURRENT={Format(FindCurrentPrice(rows, symbol))}",
            $"STOP={Format(stopPrice)}",
            $"TARGET={Format(targetPrice)}"
        });
    }

    private static double? FindNearestPlainNumber(List<OcrRow> rows, OcrRow anchor, double maxDx, double maxDy, double min, double max)
    {
        return rows
            .Where(row => !ReferenceEquals(row, anchor))
            .Select(row => new
            {
                value = Regex.IsMatch(row.Text.Trim(), @"^\d+(?:\.\d+)?$") ? ParseNumber(row.Text.Trim()) : null,
                dx = Math.Abs((row.X + row.Width / 2) - (anchor.X + anchor.Width / 2)),
                dy = Math.Abs((row.Y + row.Height / 2) - (anchor.Y + anchor.Height / 2)),
            })
            .Where(item => item.value is not null && item.value >= min && item.value <= max)
            .Where(item => item.dx <= maxDx && item.dy <= maxDy)
            .OrderBy(item => item.dy * 4 + item.dx)
            .Select(item => item.value)
            .FirstOrDefault();
    }

    private static string? FindNearestOrderType(List<OcrRow> rows, OcrRow anchor)
    {
        var candidates = rows
            .Where(row => !ReferenceEquals(row, anchor))
            .Where(row => Regex.IsMatch(row.Text.Trim(), @"^(Limit|Stop|Market)$", RegexOptions.IgnoreCase))
            .Select(row => new
            {
                row,
                dx = Math.Abs((row.X + row.Width / 2) - (anchor.X + anchor.Width / 2)),
                dy = Math.Abs((row.Y + row.Height / 2) - (anchor.Y + anchor.Height / 2)),
            })
            .Where(item => item.dx <= 180 && item.dy <= 95)
            .OrderBy(item => item.dy * 4 + item.dx)
            .ToList();

        if (candidates.Count == 0) return null;
        if (candidates.Count > 1 && Math.Abs(candidates[0].dy - candidates[1].dy) < 8) return null;
        return candidates[0].row.Text.Trim().ToUpperInvariant();
    }

    private static double? FindRiskRewardPrice(List<OcrRow> rows, OcrRow anchor, bool negative)
    {
        var signPattern = negative
            ? @"(^|\s)-\s*\$?\d[\d,]*(?:\.\d+)?\s*(USD)?\b|\bstop loss\b"
            : @"(^|\s)\+\s*\$?\d[\d,]*(?:\.\d+)?\s*(USD)?\b|\b(take profit|target)\b";

        var riskAnchor = rows
            .Where(row => Regex.IsMatch(row.Text, signPattern, RegexOptions.IgnoreCase))
            .OrderBy(row => VerticalDistance(row, anchor))
            .FirstOrDefault();

        return riskAnchor is null ? null : FindNearestPriceWide(rows, riskAnchor);
    }

    private static double? FindNearestPriceWide(List<OcrRow> rows, OcrRow anchor)
    {
        return rows
            .Where(row => !ReferenceEquals(row, anchor))
            .Select(row => new
            {
                price = Regex.IsMatch(row.Text, @"USD|\$", RegexOptions.IgnoreCase) ? null : ExtractPrice(row.Text),
                dy = Math.Abs((row.Y + row.Height / 2) - (anchor.Y + anchor.Height / 2)),
                dx = row.X - (anchor.X + anchor.Width),
            })
            .Where(item => item.price is not null && item.dy <= Math.Max(12, anchor.Height) && item.dx >= -8 && item.dx <= 520)
            .OrderBy(item => item.dy * 5 + Math.Abs(item.dx))
            .Select(item => item.price)
            .FirstOrDefault();
    }

    /// <summary>
    /// Instrument of the active pane. Order of trust: the pane's own header
    /// (ticker or description), then the focused-window title, then any
    /// recognizable ticker/contract inside the (already pane-scoped) rows.
    /// </summary>
    public static string? InferSymbol(List<OcrRow> rows, OcrRow? activeAnchor, string? titleSymbol)
    {
        var scoped = rows.Take(400).ToList();

        var headers = scoped.Where(row => InstrumentCatalog.PaneHeader.IsMatch(row.Text));
        if (activeAnchor is not null)
            headers = headers.Where(row => row.Y < activeAnchor.Y).OrderByDescending(row => row.Y);
        foreach (var header in headers)
        {
            var fromHeader = TickerIn(header.Text) ?? InstrumentCatalog.FromDescription(header.Text);
            if (fromHeader is not null) return fromHeader;
        }

        if (titleSymbol is not null) return titleSymbol;

        foreach (var row in scoped.Take(220))
        {
            var found = TickerIn(row.Text);
            if (found is not null) return found;
        }

        return InstrumentCatalog.FromDescription(string.Join(" ", scoped.Take(220).Select(r => r.Text)));
    }

    private static string? TickerIn(string text)
    {
        var upper = text.ToUpperInvariant();
        var contract = Regex.Match(upper, $@"\b((?:{InstrumentCatalog.RootAlternation})[FGHJKMNQUVXZ]\d{{2,4}})\b");
        if (contract.Success)
        {
            var normalized = InstrumentCatalog.NormalizeContractRoot(contract.Groups[1].Value);
            if (normalized is not null) return normalized;
        }
        foreach (Match continuous in Regex.Matches(upper, @"\b([A-Z0-9]{2,6}[1I]?!?)\b"))
        {
            var normalized = InstrumentCatalog.NormalizeTicker(continuous.Groups[1].Value);
            if (normalized is not null) return normalized;
        }
        return null;
    }

    private static double? FindCurrentPrice(List<OcrRow> rows, string? symbol)
    {
        // Only explicitly labelled last/current values. Bid/ask midpoints and
        // nearby indicator/crosshair prices are not the current chart price.
        // TradingView's current price marker pairs a contract name with its
        // price on the right axis (for example MYMZ2026 | 52,383).
        foreach (var row in rows.Where(row => InstrumentCatalog.ContractMarker.IsMatch(row.Text.Trim())))
        {
            var token = row.Text.Trim().Split(' ', StringSplitOptions.RemoveEmptyEntries)[0];
            if (symbol is null || InstrumentCatalog.NormalizeContractRoot(token) != symbol) continue;
            var inline = Regex.Match(row.Text.Trim(), @"^\S+\s+(-?[\d,]+(?:\.\d+)?)$");
            if (inline.Success && InstrumentCatalog.Price(symbol, ParseNumber(inline.Groups[1].Value)) is double inlinePrice) return inlinePrice;
            var price = rows.Where(other => other.X >= row.X + row.Width - 4 && other.X <= row.X + row.Width + 100)
                .Where(other => Regex.IsMatch(other.Text.Trim(), @"^-?[\d,]+(?:\.\d+)?$") && VerticalDistance(other, row) < 10)
                .OrderBy(other => VerticalDistance(other, row))
                .Select(other => InstrumentCatalog.Price(symbol, ParseNumber(other.Text.Trim()))).FirstOrDefault(value => value is not null);
            if (price is not null) return price;
        }
        var labels = rows.Select(row => Regex.Match(row.Text.Trim(), @"^(?:Last|Current)\s*:?\s*(-?[\d,]+(?:\.\d+)?)$", RegexOptions.IgnoreCase))
            .Where(match => match.Success)
            .Select(match => InstrumentCatalog.Price(symbol, ParseNumber(match.Groups[1].Value)))
            .Where(value => value is not null).Distinct().ToArray();
        return labels.Length == 1 ? labels[0] : null;
    }

    private static double? FindNearestPrice(List<OcrRow> rows, OcrRow anchor, bool preferRight)
    {
        var candidates = rows
            .Where(row => !ReferenceEquals(row, anchor))
            .Select(row => new
            {
                price = Regex.IsMatch(row.Text, @"USD|\$", RegexOptions.IgnoreCase) ? null : ExtractPrice(row.Text),
                dy = Math.Abs((row.Y + row.Height / 2) - (anchor.Y + anchor.Height / 2)),
                dx = row.X - (anchor.X + anchor.Width)
            })
            .Where(x => x.price is not null && x.dy <= Math.Max(12, anchor.Height))
            .Where(x => !preferRight || x.dx >= -20)
            .OrderBy(x => x.dy * 4 + Math.Abs(x.dx))
            .FirstOrDefault();

        return candidates?.price;
    }

    /// <summary>
    /// Repairs real Windows OCR misreads inside numbers before they are parsed:
    /// letters read for digits ("75B" -> 758, "730.OO" -> 730.00), a space after the
    /// thousands comma ("50, 752" -> 50,752), and a period read for the thousands
    /// comma ("50.752" -> 50,752, only when the plain value is too small to be a price).
    /// </summary>
    internal static string NormalizeNumerals(string text)
    {
        static char Digit(char c) => c switch { 'O' or 'o' => '0', 'B' => '8', 'I' or 'l' => '1', _ => c };
        var swapped = Regex.Replace(text, @"\d[\dOoBIl,.]*[\dOoBIl]|(?<![A-Za-z])[OoBIl]+(?=[\d,.]*\d)",
            match => new string(match.Value.Select(Digit).ToArray()));
        var commas = Regex.Replace(swapped, @"(\d),\s+(\d{3})(?!\d)", "$1,$2");
        return Regex.Replace(commas, @"(?<![\d.,])(\d{1,3})\.(\d{3})(?![\d.,])", match =>
            double.TryParse(match.Value, NumberStyles.Any, CultureInfo.InvariantCulture, out var plain) && plain < 100
                ? match.Groups[1].Value + "," + match.Groups[2].Value
                : match.Value);
    }

    private static double? ExtractPrice(string text)
    {
        text = NormalizeNumerals(text);
        var matches = Regex.Matches(text, @"(?<![\d$A-Za-z])\d{1,3}(?:,\d{3})+(?:\.\d{1,4})?|(?<![\d$A-Za-z])\d{4,6}(?:\.\d{1,4})?");
        foreach (Match match in matches)
        {
            var raw = match.Value.Replace(",", "");
            if (!double.TryParse(raw, NumberStyles.Any, CultureInfo.InvariantCulture, out var value)) continue;
            if (value >= 100 && value <= 1_000_000) return value;
        }
        return null;
    }

    private static double? ParseNumber(string raw) =>
        double.TryParse(raw, NumberStyles.Any, CultureInfo.InvariantCulture, out var value) ? value : null;

    private static double VerticalDistance(OcrRow a, OcrRow b) =>
        Math.Abs((a.Y + a.Height / 2) - (b.Y + b.Height / 2));

    private static string Format(double? value) =>
        value?.ToString("0.####", CultureInfo.InvariantCulture) ?? "";

    private static string Sanitize(string value) =>
        value.Replace("|", "/").Replace("\r", " ").Replace("\n", " ").Trim();
}
