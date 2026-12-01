using System.Globalization;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace JarvisObserver;

/// <summary>
/// One reading of the TradingView order/position surface, parsed from the
/// canonical "JARVIS_OCR_EXECUTION|STATUS=...|..." line.
/// </summary>
internal sealed record ExecutionRead(
    string Status,
    string? Symbol,
    string? Side,
    double? Quantity,
    string? OrderType,
    double? Entry,
    double? Current,
    double? Stop,
    double? Target,
    double? Pnl,
    DateTime At,
    DateTime? CurrentAt = null,
    DateTime? PnlAt = null,
    IReadOnlyList<ExecutionTarget>? Targets = null,
    bool QuantityRejected = false,
    DateTime? SampleAt = null,
    string? Evidence = null,
    string? Contract = null,
    IReadOnlyList<ExecutionTarget>? Stops = null)
{
    public static ExecutionRead? Parse(string? text, DateTime at)
    {
        if (string.IsNullOrWhiteSpace(text)) return null;
        var line = text.Split('\n').Select(l => l.Trim()).FirstOrDefault(l => l.StartsWith("JARVIS_OCR_EXECUTION|", StringComparison.Ordinal));
        if (line is null) return null;
        var fields = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        foreach (var part in line.Split('|').Skip(1))
        {
            var kv = part.Split('=', 2);
            if (kv.Length == 2) fields[kv[0].Trim()] = kv[1].Trim();
        }
        if (!fields.TryGetValue("STATUS", out var status) || string.IsNullOrWhiteSpace(status)) return null;
        status = status.ToUpperInvariant();
        if (status is not ("FLAT" or "PREPARING" or "PENDING" or "OPEN")) return null;
        string? Text(string key) => fields.TryGetValue(key, out var v) && !string.IsNullOrWhiteSpace(v) ? v.ToUpperInvariant() : null;
        double? Number(string key) => fields.TryGetValue(key, out var v) && double.TryParse(v.Replace(",", ""), NumberStyles.Float, CultureInfo.InvariantCulture, out var n) && double.IsFinite(n) ? n : null;
        var side = Text("SIDE");
        if (side is not (null or "LONG" or "SHORT")) side = null;
        var sampleAt = at;
        // FLAT is only emitted after several clean scans; SINCE is the first of
        // them, so a cancel/exit is time-stamped when the order actually vanished.
        if (status == "FLAT" && fields.TryGetValue("SINCE", out var since) &&
            DateTime.TryParse(since, CultureInfo.InvariantCulture, DateTimeStyles.AdjustToUniversal | DateTimeStyles.AssumeUniversal, out var sinceAt) &&
            sinceAt <= at.ToUniversalTime() && at.ToUniversalTime() - sinceAt < TimeSpan.FromMinutes(1))
        {
            at = sinceAt;
        }
        var symbol = InstrumentCatalog.NormalizeContractRoot(Text("SYMBOL"));
        var rawQuantity = Number("QTY");
        var rejected = Text("QTY_REJECTED") is not null
            || (rawQuantity is not null && InstrumentCatalog.Quantity(rawQuantity) is null);
        var quantity = Text("QTY_SOURCE") == "BRACKET" ? null : InstrumentCatalog.Quantity(rawQuantity);
        var current = InstrumentCatalog.Price(symbol, Number("CURRENT"));
        var pnl = Number("PNL");
        ExecutionTarget[] Prices(string key) => (Text(key) ?? "").Split(';', StringSplitOptions.RemoveEmptyEntries)
            .Select(part => part.Split(':'))
            .Where(part => part.Length == 2
                && double.TryParse(part[0], NumberStyles.Float, CultureInfo.InvariantCulture, out _)
                && double.TryParse(part[1], NumberStyles.Float, CultureInfo.InvariantCulture, out _))
            .Select(part => new ExecutionTarget(double.Parse(part[0], CultureInfo.InvariantCulture), double.Parse(part[1], CultureInfo.InvariantCulture)))
            .Where(target => InstrumentCatalog.Price(symbol, target.Price) is not null && InstrumentCatalog.Quantity(target.Quantity) is not null)
            .ToArray();
        var targets = Prices("TARGETS");
        var stops = Prices("STOPS");
        return new ExecutionRead(status, symbol, side, quantity, Text("TYPE"),
            InstrumentCatalog.Price(symbol, Number("ENTRY"), status == "OPEN" ? quantity : null), current,
            InstrumentCatalog.Price(symbol, Number("STOP")), InstrumentCatalog.Price(symbol, Number("TARGET")), pnl, at,
            current is null ? null : at, pnl is null ? null : at,
            targets.Length > 0 ? targets : null, rejected, sampleAt, Text("EVIDENCE"), Text("CONTRACT"), stops);
    }
}

internal sealed record ExecutionTarget(double Price, double Quantity);
internal sealed record ProtectiveObservation(string LocalId, string Role, double Price, double? Quantity, bool Visible, DateTime LastSeenAt);
internal sealed record ScreenClosure(string Id, DateTime At, string Evidence);
internal sealed record LifecycleCheckpoint(string Scope, JournalTrade? Open, JournalTrade? Closed, int Sequence, DateTime? LatestReadAt,
    List<ScreenClosure>? Closures = null, ExecutionRead? ConfirmedRead = null, DateTime? StagedSince = null);
internal sealed record JournalBundle(JournalTrade Trade, List<JournalEvent> Events, DateTime DueAt);
internal sealed record JournalCheckpoint(LifecycleCheckpoint Lifecycle, List<JournalEvent> CurrentEvents,
    List<JournalEvent> PendingWrites, List<JournalBundle> Bundles);

internal sealed class JournalEvent
{
    [JsonPropertyName("id")] public string Id { get; set; } = "";
    [JsonPropertyName("tradeId")] public string? TradeId { get; set; }
    [JsonPropertyName("type")] public string Type { get; set; } = "";
    [JsonPropertyName("at")] public DateTime At { get; set; }
    [JsonPropertyName("symbol")] public string? Symbol { get; set; }
    [JsonPropertyName("side")] public string? Side { get; set; }
    [JsonPropertyName("quantity")] public double? Quantity { get; set; }
    [JsonPropertyName("price")] public double? Price { get; set; }
    [JsonPropertyName("stopPrice")] public double? StopPrice { get; set; }
    [JsonPropertyName("targetPrice")] public double? TargetPrice { get; set; }
    [JsonPropertyName("currentPrice")] public double? CurrentPrice { get; set; }
    [JsonPropertyName("pnl")] public double? Pnl { get; set; }
    [JsonPropertyName("payload")] public Dictionary<string, object?> Payload { get; set; } = new();
}

internal sealed class JournalTrade
{
    [JsonPropertyName("id")] public string Id { get; set; } = "";
    [JsonPropertyName("symbol")] public string Symbol { get; set; } = "";
    [JsonPropertyName("side")] public string Side { get; set; } = "";
    [JsonPropertyName("quantity")] public double Quantity { get; set; }
    [JsonPropertyName("initialQuantity")] public double? InitialQuantity { get; set; }
    [JsonPropertyName("initialEntry")] public double? InitialEntry { get; set; }
    [JsonPropertyName("maxQuantity")] public double MaxQuantity { get; set; }
    [JsonPropertyName("entryPrice")] public double? EntryPrice { get; set; }
    [JsonPropertyName("initialStop")] public double? InitialStop { get; set; }
    [JsonPropertyName("initialTarget")] public double? InitialTarget { get; set; }
    [JsonPropertyName("initialTargets")] public IReadOnlyList<ExecutionTarget>? InitialTargets { get; set; }
    [JsonPropertyName("stopPrice")] public double? StopPrice { get; set; }
    [JsonPropertyName("targetPrice")] public double? TargetPrice { get; set; }
    [JsonPropertyName("preparedAt")] public DateTime? PreparedAt { get; set; }
    [JsonPropertyName("openedAt")] public DateTime OpenedAt { get; set; }
    [JsonPropertyName("closedAt")] public DateTime? ClosedAt { get; set; }
    [JsonPropertyName("exitPrice")] public double? ExitPrice { get; set; }
    [JsonPropertyName("lastPnl")] public double? LastPnl { get; set; }
    [JsonPropertyName("mfePrice")] public double? MfePrice { get; set; }
    [JsonPropertyName("maePrice")] public double? MaePrice { get; set; }
    [JsonPropertyName("lastCurrent")] public double? LastCurrent { get; set; }
    [JsonPropertyName("lastCurrentAt")] public DateTime? LastCurrentAt { get; set; }
    [JsonPropertyName("lastPnlAt")] public DateTime? LastPnlAt { get; set; }
    [JsonPropertyName("contract")] public string? Contract { get; set; }
    [JsonPropertyName("scope")] public string? Scope { get; set; }
    [JsonPropertyName("closureEvidence")] public string? ClosureEvidence { get; set; }
    [JsonPropertyName("protectiveOrders")] public List<ProtectiveObservation> ProtectiveOrders { get; set; } = new();
}

/// <summary>
/// Debounced trade lifecycle state machine over local screen reads.
///
/// Records screen-derived lifecycle evidence for later reconciliation:
/// PREPARING → ORDER_WORKING → ENTRY → management → EXIT, plus cancellation.
/// Repeated positive evidence is required for position transitions. Loss of
/// chart visibility only affects observation health.
/// Pure logic: no IO, no clock, fully unit-testable.
/// </summary>
internal sealed class TradeLifecycle
{
    public const int ConfirmReads = 2;
    /// <summary>An opposite-side position must be read this many times in a row before it replaces a confirmed one.</summary>
    public const int ReversalConfirmReads = 6;

    /// <summary>Reads since the last one that agreed with the held position (0 = the latest read agrees).</summary>
    public int UncertainReads { get; private set; }

    private string _confirmedStatus = "FLAT";
    private string? _candidateKey;
    private int _candidateCount;
    private DateTime _candidateFirstAt;
    private ExecutionRead? _lastConfirmed;
    private DateTime? _stagedSince;
    private (double? Stop, double? Target)? _pendingManagement;
    private int _managementCount;
    private double? _pendingSize;
    private int _sizeCount;
    private int _sequence;
    private DateTime? _latestReadAt;
    private ExecutionRead? _latestPositionRead;
    private DateTime? _lastEmptySample;
    private int _emptySamples;
    private readonly List<ScreenClosure> _closures = new();

    public JournalTrade? OpenTrade { get; private set; }
    public string ConfirmedStatus => _confirmedStatus;
    public DateTime? StagedSince => _stagedSince;
    public string DevicePrefix { get; init; } = "obs";
    public string Scope { get; init; } = "local";

    public LifecycleCheckpoint Checkpoint() => new(Scope, OpenTrade, LastClosedTrade, _sequence, _latestReadAt,
        _closures, _lastConfirmed, _stagedSince);

    public bool Restore(LifecycleCheckpoint checkpoint)
    {
        if (checkpoint.Scope != Scope || (checkpoint.Open is { } trade && trade.Scope != Scope)) return false;
        OpenTrade = checkpoint.Open;
        LastClosedTrade = checkpoint.Closed;
        _sequence = checkpoint.Sequence;
        _latestReadAt = checkpoint.LatestReadAt;
        _stagedSince = checkpoint.StagedSince;
        _lastConfirmed = checkpoint.ConfirmedRead;
        _confirmedStatus = _lastConfirmed?.Status ?? "FLAT";
        _candidateKey = _lastConfirmed is null ? null : Key(_lastConfirmed);
        _closures.Clear();
        _closures.AddRange(checkpoint.Closures ?? new());
        if (_closures.Count == 0 && checkpoint.Closed is { ClosedAt: DateTime at, ClosureEvidence: string evidence } closed)
            _closures.Add(new ScreenClosure(closed.Id, at, evidence));
        if (OpenTrade is { } position)
        {
            _confirmedStatus = "OPEN";
            _lastConfirmed = Display(null, position.OpenedAt);
            _candidateKey = Key(_lastConfirmed!);
            UncertainReads = 1;
        }
        return true;
    }

    public void Unavailable()
    {
        if (OpenTrade is not null) UncertainReads++;
        _candidateKey = null;
        _candidateCount = 0;
        _pendingManagement = null;
        _managementCount = 0;
        _pendingSize = null;
        _sizeCount = 0;
    }

    public void BreakEmptyEvidence()
    {
        _lastEmptySample = null;
        _emptySamples = 0;
    }

    public string? WorkingCancellationCanonical(string semantic)
    {
        if (OpenTrade is not null || _lastConfirmed is not { Status: "PENDING", Symbol: string symbol, Side: string side,
            Quantity: double quantity, Entry: double entry }) return null;
        foreach (var field in semantic.Split(new[] { '|', '\n', '\r' }))
        {
            var match = System.Text.RegularExpressions.Regex.Match(field.Trim(),
                @"^(Buy|Sell)\s+(\d+)\s+(\S+)\s+@\s+([\d,.]+)\s+(?:Limit|Stop|Market)\s*[-:]\s*Cancel(?:led|ed)$",
                System.Text.RegularExpressions.RegexOptions.IgnoreCase);
            if (!match.Success || InstrumentCatalog.NormalizeContractRoot(match.Groups[3].Value) != symbol
                || !string.Equals(match.Groups[1].Value, side == "LONG" ? "BUY" : "SELL", StringComparison.OrdinalIgnoreCase)
                || !double.TryParse(match.Groups[2].Value, NumberStyles.None, CultureInfo.InvariantCulture, out var size) || size != quantity
                || !double.TryParse(match.Groups[4].Value, NumberStyles.Number, CultureInfo.InvariantCulture, out var price) || price != entry) continue;
            return "JARVIS_OCR_EXECUTION|STATUS=FLAT|EVIDENCE=ENTRY_ORDER_CANCELLED";
        }
        return null;
    }

    private static string Key(ExecutionRead read) => read.Status == "OPEN"
        ? $"OPEN|{read.Symbol}|{read.Side}|{read.Contract}"
        : read.Status == "FLAT" ? $"FLAT|{read.Evidence}" : read.Status;

    public List<JournalEvent> Observe(ExecutionRead read)
    {
        var events = new List<JournalEvent>();
        var sampleAt = read.SampleAt ?? read.At;
        if (_latestReadAt is DateTime last && sampleAt <= last) return events;
        _latestReadAt = sampleAt;
        if (OpenTrade is not null && read is { Status: "FLAT", Evidence: "POSITIONS_EMPTY" })
        {
            var consecutive = _lastEmptySample is DateTime prior && sampleAt - prior <= TimeSpan.FromSeconds(4);
            _emptySamples = consecutive ? _emptySamples + 1 : 1;
            _lastEmptySample = sampleAt;
            if (_emptySamples >= ConfirmReads)
            {
                CloseTrade(read, events);
                _lastConfirmed = read;
                _confirmedStatus = "FLAT";
                _candidateKey = null;
                _candidateCount = 0;
                BreakEmptyEvidence();
            }
            else Unavailable();
            return events;
        }
        if (OpenTrade is not null && read.Status == "FLAT" && read.Evidence != "POSITIONS_EMPTY")
        {
            Unavailable();
            return events;
        }
        if (OpenTrade is null && _lastConfirmed?.Status == "PENDING"
            && read.Status == "FLAT" && read.Evidence != "ENTRY_ORDER_CANCELLED")
        {
            return events;
        }

        // Another contract on a different chart is not a reversal of the held position.
        if (OpenTrade is { } open && read.Status == "OPEN"
            && (read.Symbol != open.Symbol || (open.Contract is not null && read.Contract is not null && read.Contract != open.Contract)))
        {
            Unavailable();
            return events;
        }
        if (read.Status == "OPEN" && OpenTrade is null
            && (read.Symbol is null || read.Side is null || InstrumentCatalog.Quantity(read.Quantity) is null || read.Entry is null))
        {
            _candidateKey = null;
            _candidateCount = 0;
            return events;
        }

        // Track price excursion and last values every read while a position is open.
        if (OpenTrade is not null && read.Status == "OPEN" && SamePosition(OpenTrade, read))
        {
            OpenTrade.Contract ??= read.Contract;
            _latestPositionRead = read;
            if (read.Current is double px)
            {
                OpenTrade.LastCurrent = px;
                OpenTrade.LastCurrentAt = read.CurrentAt ?? read.At;
                OpenTrade.MfePrice = OpenTrade.MfePrice is null ? px : OpenTrade.Side == "LONG" ? Math.Max(OpenTrade.MfePrice.Value, px) : Math.Min(OpenTrade.MfePrice.Value, px);
                OpenTrade.MaePrice = OpenTrade.MaePrice is null ? px : OpenTrade.Side == "LONG" ? Math.Min(OpenTrade.MaePrice.Value, px) : Math.Max(OpenTrade.MaePrice.Value, px);
            }
            if (read.Pnl is double pnl && !read.QuantityRejected && read.Quantity == OpenTrade.Quantity)
            {
                OpenTrade.LastPnl = pnl;
                OpenTrade.LastPnlAt = read.PnlAt ?? read.At;
            }
            DetectManagement(read, events);
            DetectSize(read, events);
            TrackProtectiveOrders(read, events);
        }
        else { _pendingSize = null; _sizeCount = 0; }

        // A confirmed position is held until a confirmed exit. While it is open, "preparing" or
        // "pending" reads are the exit orders misread (or a reading glitch), never a reason to close it.
        // Only FLAT (the reader already needs several clean scans) or a sustained opposite position ends it.
        if (OpenTrade is not null)
        {
            if (read.Status is "PREPARING" or "PENDING"
                || (read.Status == "OPEN" && !SamePosition(OpenTrade, read)
                    && (read.Quantity is null || read.Entry is null || read.Symbol is null || read.Side is null)))
            {
                UncertainReads++;
                _candidateKey = null;
                _candidateCount = 0;
                _pendingManagement = null;
                _managementCount = 0;
                return events;
            }
            UncertainReads = read.Status == "OPEN" && SamePosition(OpenTrade, read) ? 0 : UncertainReads + 1;
        }
        else UncertainReads = 0;

        if (read.Status == "OPEN" && OpenTrade is not null && !SamePosition(OpenTrade, read) && read.Evidence != "POSITION_SIGNED")
        {
            Unavailable();
            return events;
        }

        var key = Key(read);
        if (key == _candidateKey) _candidateCount++;
        else
        {
            _candidateKey = key;
            _candidateCount = 1;
            _candidateFirstAt = read.At;
        }
        var currentKey = _lastConfirmed is null ? "FLAT" : Key(_lastConfirmed);
        var needed = OpenTrade is not null && read.Status == "OPEN" && !SamePosition(OpenTrade, read) ? ReversalConfirmReads : ConfirmReads;
        if (_candidateCount < needed || key == currentKey)
        {
            if (key == currentKey) _lastConfirmed = read;
            return events;
        }

        // Time-stamp the transition when the new state first appeared, not when it was confirmed.
        Transition(_lastConfirmed, read with { At = _candidateFirstAt }, events);
        _lastConfirmed = read;
        _confirmedStatus = read.Status;
        return events;
    }

    /// <summary>
    /// What to show while a position is held: the confirmed trade (entry, side, size, stop, target),
    /// with price/P&L from the latest read only when that read agrees with the position.
    /// </summary>
    public ExecutionRead? Display(ExecutionRead? read, DateTime now)
    {
        if (OpenTrade is not { } t) return read;
        var visible = UncertainReads == 0 ? _latestPositionRead : null;
        var brackets = visible is not null && visible.Quantity == t.Quantity ? visible.Targets : null;
        return new ExecutionRead("OPEN", t.Symbol, t.Side, t.Quantity > 0 ? t.Quantity : null, null, t.EntryPrice,
            t.LastCurrent, t.StopPrice, t.TargetPrice, t.LastPnl, read?.At ?? now,
            t.LastCurrentAt, t.LastPnlAt, brackets, Contract: t.Contract);
    }

    /// <summary>The held position as a canonical line for JARVIS, so a misread never reaches the cockpit.</summary>
    public string? HeldCanonical(DateTime now)
    {
        if (Display(null, now) is not { } d) return null;
        string F(double? v) => v?.ToString("0.####", CultureInfo.InvariantCulture) ?? "";
        string D(DateTime? value) => value?.ToUniversalTime().ToString("O", CultureInfo.InvariantCulture) ?? "";
        var targets = d.Targets?.Select(target => $"{F(target.Price)}:{F(target.Quantity)}") ?? Enumerable.Empty<string>();
        var initialTargets = OpenTrade?.InitialTargets?.Select(target => $"{F(target.Price)}:{F(target.Quantity)}") ?? Enumerable.Empty<string>();
        var visible = UncertainReads == 0 ? _latestPositionRead : null;
        return string.Join("|", "JARVIS_OCR_EXECUTION", "STATUS=OPEN", $"SYMBOL={d.Symbol}", $"SIDE={d.Side}", $"QTY={F(d.Quantity)}", "TYPE=",
            $"ENTRY={F(d.Entry)}", $"CURRENT={F(d.Current)}", $"STOP={F(visible?.Stop is null ? null : d.Stop)}",
            $"TARGET={F(visible?.Target is null ? null : d.Target)}", $"TARGETS={string.Join(";", targets)}", $"PNL={F(d.Pnl)}",
            $"INITIAL_STOP={F(OpenTrade?.InitialStop)}", $"INITIAL_TARGET={F(OpenTrade?.InitialTarget)}",
            $"INITIAL_TARGETS={string.Join(";", initialTargets)}",
            $"INITIAL_QTY={F(OpenTrade?.InitialQuantity)}", $"INITIAL_ENTRY={F(OpenTrade?.InitialEntry)}",
            $"PRICE_AT={D(d.CurrentAt)}", $"PNL_AT={D(d.PnlAt)}", $"POSITION_AT={D(_latestPositionRead?.SampleAt ?? _latestPositionRead?.At)}",
            $"POSITION_ID={OpenTrade!.Id}", $"POSITION_OPENED_AT={D(OpenTrade.OpenedAt)}", $"CONTRACT={OpenTrade.Contract}",
            $"PROTECTIVE={string.Join(";", OpenTrade.ProtectiveOrders.OrderByDescending(order => order.Visible).ThenByDescending(order => order.LastSeenAt).Take(100)
                .Select(order => $"{order.LocalId}:{order.Role}:{F(order.Price)}:{F(order.Quantity)}:{(order.Visible ? "VISIBLE" : "UNOBSERVED")}:{order.LastSeenAt.ToUniversalTime().Ticks}"))}",
            $"HELD={(UncertainReads > 0 ? "UNCERTAIN" : "CONFIRMED")}");
    }

    public string? ClosureCanonical() => _closures.Count == 0 ? null
        : string.Join("\n", _closures.Select(closure =>
            $"JARVIS_POSITION_CLOSURE|POSITION_ID={closure.Id}|AT={closure.At.ToUniversalTime():O}|EVIDENCE={closure.Evidence}"));

    private void TrackProtectiveOrders(ExecutionRead read, List<JournalEvent> events)
    {
        var trade = OpenTrade!;
        var seen = new List<(string Role, double Price, double? Quantity)>();
        if (read.Stops is { Count: > 0 } stops)
            seen.AddRange(stops.Select(stop => ("STOP", stop.Price, (double?)stop.Quantity)));
        else if (read.Stop is double stop) seen.Add(("STOP", stop, null));
        if (read.Targets is { Count: > 0 } targets)
            seen.AddRange(targets.Select(target => ("TARGET", target.Price, (double?)target.Quantity)));
        else if (read.Target is double targetPrice) seen.Add(("TARGET", targetPrice, null));
        var changed = false;
        var matched = new HashSet<string>();
        foreach (var order in seen)
        {
            var index = trade.ProtectiveOrders.FindIndex(item => !matched.Contains(item.LocalId)
                && (item.Role, item.Price, item.Quantity) == order);
            if (index < 0)
            {
                var item = new ProtectiveObservation(Guid.NewGuid().ToString("N"), order.Role, order.Price, order.Quantity, true, read.At);
                trade.ProtectiveOrders.Add(item);
                matched.Add(item.LocalId);
                changed = true;
            }
            else
            {
                var item = trade.ProtectiveOrders[index];
                matched.Add(item.LocalId);
                changed |= !item.Visible;
                trade.ProtectiveOrders[index] = item with { Visible = true, LastSeenAt = read.At };
            }
        }
        for (var index = 0; index < trade.ProtectiveOrders.Count; index++)
        {
            var item = trade.ProtectiveOrders[index];
            if (!item.Visible || matched.Contains(item.LocalId)) continue;
            trade.ProtectiveOrders[index] = item with { Visible = false };
            changed = true;
        }
        if (changed)
            events.Add(Event("PROTECTIVE_ORDERS", read, trade, payload: new() { ["observations"] = trade.ProtectiveOrders.ToArray() }));
    }

    private static bool SamePosition(JournalTrade trade, ExecutionRead read) =>
        string.Equals(trade.Symbol, read.Symbol, StringComparison.OrdinalIgnoreCase) && trade.Side == read.Side
        && (trade.Contract is null || read.Contract is null || trade.Contract == read.Contract);

    private void DetectManagement(ExecutionRead read, List<JournalEvent> events)
    {
        var trade = OpenTrade!;
        var candidate = (read.Stop ?? trade.StopPrice, read.Target ?? trade.TargetPrice);
        var differs = Diff(candidate.Item1, trade.StopPrice) || Diff(candidate.Item2, trade.TargetPrice);
        if (!differs)
        {
            _pendingManagement = null;
            _managementCount = 0;
            return;
        }
        if (_pendingManagement is { } pending && !Diff(pending.Stop, candidate.Item1) && !Diff(pending.Target, candidate.Item2))
        {
            _managementCount++;
        }
        else
        {
            _pendingManagement = candidate;
            _managementCount = 1;
        }
        if (_managementCount < ConfirmReads) return;

        if (Diff(candidate.Item1, trade.StopPrice))
        {
            var from = trade.StopPrice;
            trade.StopPrice = candidate.Item1;
            events.Add(Event("STOP_MOVED", read, trade, payload: new() { ["from"] = from }));
        }
        if (Diff(candidate.Item2, trade.TargetPrice))
        {
            var from = trade.TargetPrice;
            trade.TargetPrice = candidate.Item2;
            events.Add(Event("TARGET_MOVED", read, trade, payload: new() { ["from"] = from }));
        }
        _pendingManagement = null;
        _managementCount = 0;
    }

    private void DetectSize(ExecutionRead read, List<JournalEvent> events)
    {
        var trade = OpenTrade!;
        var size = InstrumentCatalog.Quantity(read.Quantity);
        if (read.QuantityRejected || size is null || size == trade.Quantity)
        {
            _pendingSize = null;
            _sizeCount = 0;
            return;
        }
        _sizeCount = _pendingSize == size ? _sizeCount + 1 : 1;
        _pendingSize = size;
        if (_sizeCount < ConfirmReads) return;
        var from = trade.Quantity;
        trade.Quantity = size.Value;
        trade.MaxQuantity = Math.Max(trade.MaxQuantity, size.Value);
        trade.EntryPrice = read.Entry;
        trade.LastPnl = read.Pnl;
        trade.LastPnlAt = read.Pnl is null ? null : read.PnlAt ?? read.At;
        events.Add(Event("SIZE_CHANGED", read, trade, payload: new() {
            ["from"] = from, ["change"] = size.Value < from ? "POSITION_REDUCTION" : "POSITION_ADDITION",
            ["executionVerification"] = "AWAITING_RECONCILIATION"
        }));
        _pendingSize = null;
        _sizeCount = 0;
    }

    private void Transition(ExecutionRead? from, ExecutionRead to, List<JournalEvent> events)
    {
        var fromStatus = from?.Status ?? "FLAT";

        // Leaving an open position (flat, or a different position = reversal).
        if (OpenTrade is not null && (to.Status != "OPEN" || !SamePosition(OpenTrade, to)))
        {
            CloseTrade(to, events);
        }

        switch (to.Status)
        {
            case "PREPARING":
                _stagedSince ??= to.At;
                if (fromStatus != "PREPARING") events.Add(Event("PREPARING", to, null));
                break;
            case "PENDING":
                _stagedSince ??= to.At;
                events.Add(Event("ORDER_WORKING", to, null));
                break;
            case "OPEN":
                if (OpenTrade is null) OpenNewTrade(to, events);
                break;
            case "FLAT":
                if (fromStatus == "PREPARING" || (fromStatus == "PENDING" && to.Evidence == "ENTRY_ORDER_CANCELLED"))
                {
                    events.Add(Event("ORDER_CANCELLED", from!, null,
                        payload: new() { ["evidence"] = fromStatus == "PREPARING" ? "DRAFT_DISMISSED" : to.Evidence }));
                }
                _stagedSince = null;
                break;
        }
    }

    private void OpenNewTrade(ExecutionRead read, List<JournalEvent> events)
    {
        var symbol = read.Symbol ?? "UNKNOWN";
        var side = read.Side ?? "LONG";
        var trade = new JournalTrade
        {
            Id = $"{DevicePrefix}:{Guid.NewGuid():N}",
            Symbol = symbol,
            Contract = read.Contract,
            Scope = Scope,
            Side = side,
            Quantity = read.Quantity ?? 0,
            InitialQuantity = read.Quantity,
            InitialEntry = read.Entry,
            MaxQuantity = read.Quantity ?? 0,
            EntryPrice = read.Entry,
            InitialStop = read.Stop,
            InitialTarget = read.Target,
            InitialTargets = read.Targets,
            StopPrice = read.Stop,
            TargetPrice = read.Target,
            PreparedAt = _stagedSince,
            OpenedAt = read.At,
            LastCurrent = read.Current,
            LastCurrentAt = read.CurrentAt ?? (read.Current is null ? null : read.At),
            MfePrice = read.Current,
            MaePrice = read.Current,
            LastPnl = read.Pnl,
            LastPnlAt = read.PnlAt ?? (read.Pnl is null ? null : read.At),
        };
        OpenTrade = trade;
        _latestPositionRead = read;
        _stagedSince = null;
        events.Add(Event("ENTRY", read, trade, price: read.Entry, payload: new() { ["preparedAt"] = trade.PreparedAt }));
        TrackProtectiveOrders(read, events);
    }

    private void CloseTrade(ExecutionRead read, List<JournalEvent> events)
    {
        var trade = OpenTrade!;
        trade.ClosedAt = read.At;
        trade.ClosureEvidence = read.Status == "FLAT" ? "POSITIONS_EMPTY" : "OPPOSITE_POSITION_CONFIRMED";
        _closures.Add(new ScreenClosure(trade.Id, read.At, trade.ClosureEvidence));
        if (_closures.Count > 64) _closures.RemoveAt(0);
        events.Add(Event("EXIT", read, trade, price: trade.ExitPrice, payload: new()
        {
            ["closureEvidence"] = trade.ClosureEvidence,
            ["exitReason"] = null,
            ["lastObservedMarketPrice"] = trade.LastCurrent,
            ["lastObservedMarketAt"] = trade.LastCurrentAt,
            ["lastObservedOpenPnl"] = trade.LastPnl,
            ["lastObservedOpenPnlAt"] = trade.LastPnlAt,
            ["mfePrice"] = trade.MfePrice,
            ["maePrice"] = trade.MaePrice,
            ["entryPrice"] = trade.EntryPrice,
            ["initialStop"] = trade.InitialStop,
            ["initialTarget"] = trade.InitialTarget,
            ["maxQuantity"] = trade.MaxQuantity,
            ["preparedAt"] = trade.PreparedAt,
            ["openedAt"] = trade.OpenedAt,
        }));
        LastClosedTrade = trade;
        OpenTrade = null;
        _latestPositionRead = null;
    }

    public JournalTrade? LastClosedTrade { get; private set; }

    private JournalEvent Event(string type, ExecutionRead read, JournalTrade? trade, double? price = null, Dictionary<string, object?>? payload = null)
    {
        _sequence++;
        return new JournalEvent
        {
            Id = type == "EXIT" && trade is not null ? $"{trade.Id}:EXIT" : $"{DevicePrefix}:{read.At:yyyyMMddTHHmmssfff}:{_sequence}:{type}",
            TradeId = trade?.Id,
            Type = type,
            At = read.At,
            Symbol = trade?.Symbol ?? read.Symbol,
            Side = trade?.Side ?? read.Side,
            Quantity = trade?.Quantity ?? read.Quantity,
            Price = type == "EXIT" ? price : price ?? read.Entry,
            StopPrice = trade?.StopPrice ?? read.Stop,
            TargetPrice = trade?.TargetPrice ?? read.Target,
            CurrentPrice = read.Current ?? trade?.LastCurrent,
            Pnl = type == "EXIT" ? null : trade?.LastPnl ?? read.Pnl,
            Payload = payload ?? new(),
        };
    }

    private static bool Diff(double? a, double? b)
    {
        if (a is null && b is null) return false;
        if (a is null || b is null) return a is not null; // a value appearing counts; a value disappearing (OCR miss) does not
        return Math.Abs(a.Value - b.Value) > 1e-6;
    }
}

/// <summary>Persists journal events locally (append-only) so nothing is lost when offline.</summary>
internal sealed class TradeJournalStore
{
    private readonly string _dir;
    private readonly object _gate = new();
    public static readonly JsonSerializerOptions Json = new() { DefaultIgnoreCondition = JsonIgnoreCondition.Never };

    public TradeJournalStore(string root)
    {
        _dir = Path.Combine(root, "journal");
        Directory.CreateDirectory(_dir);
    }

    public string EventsPath => Path.Combine(_dir, "events.jsonl");
    private string TradesPath => Path.Combine(_dir, "trades.jsonl");
    private string CheckpointPath => Path.Combine(_dir, "lifecycle.json");
    private HashSet<string>? _eventsWritten;
    private HashSet<string>? _tradesWritten;

    public JournalCheckpoint? LoadCheckpoint()
    {
        lock (_gate)
        {
            if (!File.Exists(CheckpointPath)) return null;
            return JsonSerializer.Deserialize<JournalCheckpoint>(File.ReadAllText(CheckpointPath), Json)
                ?? throw new IOException("Observer lifecycle checkpoint is empty.");
        }
    }

    public void SaveCheckpoint(JournalCheckpoint checkpoint)
    {
        lock (_gate)
        {
            var temporary = CheckpointPath + ".tmp";
            using (var stream = new FileStream(temporary, FileMode.Create, FileAccess.Write, FileShare.None))
            {
                JsonSerializer.Serialize(stream, checkpoint, Json);
                stream.Flush(flushToDisk: true);
            }
            File.Move(temporary, CheckpointPath, overwrite: true);
        }
    }

    private static HashSet<string> ReadIds(string path)
    {
        var ids = new HashSet<string>();
        if (!File.Exists(path)) return ids;
        foreach (var line in File.ReadLines(path))
        {
            try
            {
                using var doc = JsonDocument.Parse(line);
                if (doc.RootElement.TryGetProperty("id", out var value) && value.GetString() is string id) ids.Add(id);
            }
            catch (JsonException) { } // Preserve historical lines, including an interrupted append.
        }
        return ids;
    }

    private static void AppendLine<T>(string path, T item)
    {
        // Start a new line even if a previous process lost power midway through an append.
        using var file = new FileStream(path, FileMode.OpenOrCreate, FileAccess.ReadWrite, FileShare.Read);
        var needsNewline = file.Length > 0 && file.Seek(-1, SeekOrigin.End) >= 0 && file.ReadByte() != '\n';
        file.Seek(0, SeekOrigin.End);
        using (var writer = new StreamWriter(file, leaveOpen: true))
        {
            if (needsNewline) writer.WriteLine();
            writer.WriteLine(JsonSerializer.Serialize(item, Json));
        }
        file.Flush(flushToDisk: true);
    }

    public void Append(IEnumerable<JournalEvent> events)
    {
        lock (_gate)
        {
            _eventsWritten ??= ReadIds(EventsPath);
            foreach (var item in events)
            {
                if (_eventsWritten.Contains(item.Id)) continue;
                AppendLine(EventsPath, item);
                _eventsWritten.Add(item.Id);
            }
        }
    }

    public void SaveTrade(JournalTrade trade)
    {
        lock (_gate)
        {
            _tradesWritten ??= ReadIds(TradesPath);
            if (_tradesWritten.Contains(trade.Id)) return;
            AppendLine(TradesPath, trade);
            _tradesWritten.Add(trade.Id);
        }
    }
}
