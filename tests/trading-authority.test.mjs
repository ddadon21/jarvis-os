// Stage 04 · Authoritative desktop/mobile synchronization.
// Synthetic evidence only: no live Observer, broker, database or historical replay.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import * as authority from '../lib/trading-authority.ts';
import * as session from '../lib/trading-session.ts';
import * as phase from '../lib/trading-phase.ts';
import * as riskEvidence from '../lib/trading-risk-evidence.ts';
import * as checkpoint from '../lib/trading-checkpoint.ts';

const T0 = Date.parse('2026-12-02T15:00:00.000Z');
const at = (secs) => new Date(T0 + secs * 1000).toISOString();

/* ---------------- pure authority rules ---------------- */

test('a client accepts only strictly newer revisions of the same lineage', () => {
  const a = { epoch: 'e1', revision: 5, committedAt: at(5) };
  assert.equal(authority.acceptsAuthority(null, a), true);
  assert.equal(authority.acceptsAuthority(a, { ...a, revision: 6, committedAt: at(6) }), true);
  assert.equal(authority.acceptsAuthority(a, { ...a }), false, 'duplicate response');
  assert.equal(authority.acceptsAuthority(a, { ...a, revision: 4, committedAt: at(4) }), false, 'reordered response');
  assert.equal(authority.acceptsAuthority(a, null), false, 'unstamped response after a stamped one');
});

test('a reset lineage is accepted, but not an older response from the previous lineage', () => {
  const current = { epoch: 'e2', revision: 3, committedAt: at(20) };
  assert.equal(authority.acceptsAuthority(current, { epoch: 'e3', revision: 1, committedAt: at(21) }), true);
  assert.equal(authority.acceptsAuthority(current, { epoch: 'e1', revision: 99, committedAt: at(10) }), false);
});

test('the most advanced stored copy wins between memory, cache and disk', () => {
  const s = (epoch, revision) => ({ authority: { epoch, revision, committedAt: at(revision) } });
  assert.equal(authority.mostAuthoritative(s('e', 2), s('e', 7), s('e', 4)).authority.revision, 7);
  assert.equal(authority.mostAuthoritative({}, s('e', 1)).authority.revision, 1, 'stamped beats legacy');
  assert.equal(authority.mostAuthoritative(s('old-boot', 9), s('new-boot', 4)).authority.revision, 9, 'higher revision wins across restarts');
  assert.equal(authority.mostAuthoritative(null, undefined), null);
});

test('observation screening rejects stale, duplicate and far-future readings only', () => {
  const base = { priorAt: T0 + 10_000, nowMs: T0 + 10_000, fingerprint: 'b', priorFingerprint: 'a' };
  assert.equal(authority.screenObservation({ ...base, incomingAt: T0 + 9_000 }), 'STALE');
  assert.equal(authority.screenObservation({ ...base, incomingAt: T0 + 10_000 + authority.FUTURE_TOLERANCE_MS + 1 }), 'FUTURE');
  assert.equal(authority.screenObservation({ ...base, incomingAt: T0 + 10_000, fingerprint: 'a' }), 'DUPLICATE');
  assert.equal(authority.screenObservation({ ...base, incomingAt: T0 + 10_000 }), null, 'same frame, different content (closure + read)');
  assert.equal(authority.screenObservation({ ...base, incomingAt: T0 + 11_000 }), null);
});

test('fingerprints ignore key order', () => {
  assert.equal(authority.observationFingerprint({ a: 1, b: { c: 2, d: [1, 2] } }), authority.observationFingerprint({ b: { d: [1, 2], c: 2 }, a: 1 }));
  assert.notEqual(authority.observationFingerprint({ a: 1 }), authority.observationFingerprint({ a: 2 }));
});

test('freshness is tracked per value: position, price, P&L, orders and connection', () => {
  const now = T0 + 60_000;
  const f = authority.tradingFreshness({
    account: { connection: 'OBSERVING', lastObservedAt: at(55) },
    observer: {
      status: 'OPEN', observedAt: at(55), positionObservedAt: at(55), currentPriceAt: at(30), openPnlAt: null,
      protectiveOrders: [{ lastSeenAt: at(10) }, { lastSeenAt: at(50) }],
    },
  }, now);
  assert.equal(f.connection.state, 'LIVE');
  assert.equal(f.connection.link, 'OBSERVING');
  assert.equal(f.position.state, 'LIVE');
  assert.equal(f.price.state, 'STALE', 'price 30s old');
  assert.equal(f.price.ageMs, 30_000);
  assert.equal(f.pnl.state, 'NONE', 'never read');
  assert.equal(f.orders.at, at(50), 'newest protective order sighting');
  assert.equal(authority.ageLabel(f.price), '30s ago');
  assert.equal(authority.ageLabel(f.pnl), '—');
});

/* ---------------- client acceptance and clock parity ---------------- */

test('every screen applies a response only when its revision is newer', () => {
  const r = (revision, epoch = 'e1') => ({ state: { account: {} }, authority: { epoch, revision, committedAt: at(revision) } });
  assert.equal(authority.shouldApplyTradingResponse(null, r(1)), true);
  assert.equal(authority.shouldApplyTradingResponse(r(5), r(6)), true);
  assert.equal(authority.shouldApplyTradingResponse(r(5), r(5)), false);
  assert.equal(authority.shouldApplyTradingResponse(r(5), r(3)), false, 'phone receives a slow older response');
  assert.equal(authority.shouldApplyTradingResponse(r(5), { state: undefined }), false);
  const legacy = (secs) => ({ state: { account: { lastObservedAt: at(secs) } } });
  assert.equal(authority.shouldApplyTradingResponse(legacy(5), legacy(4)), false, 'legacy server: observation time ordering kept');
  assert.equal(authority.shouldApplyTradingResponse(legacy(5), legacy(6)), true);
});

test('a device with a skewed clock measures ages on the server clock', () => {
  // Phone clock 90s behind the server: request sent at local 1000, answered at local 1200.
  const offset = authority.clockOffset(new Date(1100 + 90_000).toISOString(), 1000, 1200);
  assert.equal(offset, 90_000);
  assert.equal(authority.clockOffset('not a date', 1000, 1200), null);
  assert.equal(authority.clockOffset(new Date(5000).toISOString(), 1200, 1000), null);
});

/* ---------------- server runtime: one authority, durable revisions ---------------- */

function buildRuntime(checkpoints = { readTradingCheckpoint: async () => null, writeTradingCheckpoint: async () => 'NOT_CONFIGURED' }, cache = new Map()) {
  const rules = { pointValues: {}, maxTradesPerDay: 2, riskTargetDollars: 500 };
  const mocks = {
    './runtime-cache': { getCache: () => cache },
    './jarvis-runtime': { appendRuntimeEvent: async () => {}, createRuntimeEvent: (event) => event },
    './notify': { notifySoon() {} },
    './trading-session': session,
    './trading-rules': { cachedTradingRules: () => rules, getTradingRules: async () => rules },
    './trading-store': { persistTradingTransition: async () => {} },
    './trading-phase': phase,
    './trading-risk-evidence': riskEvidence,
    './trading-checkpoint': checkpoints,
    './trading-authority': authority,
  };
  const code = ts.transpileModule(readFileSync(new URL('../lib/trading-runtime.ts', import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  runInNewContext(code, { exports, require: (name) => { assert.ok(name in mocks, name); return mocks[name]; } });
  return exports;
}

// Synthetic MNQ long, real-time timestamps so the server's future check is exercised honestly.
const now = Date.now();
const live = (secs) => new Date(now - 600_000 + secs * 1000).toISOString();
const identity = {
  positionId: 'obs-stage04:synthetic', positionDeviceId: 'stage04-device', positionContract: 'MNQZ2026',
  positionOpenedAt: live(0), observationSource: 'SCREEN_OCR', status: 'OPEN', intentState: 'POSITION_OPEN',
  symbol: 'MNQ', side: 'LONG', quantity: 1, entryPrice: 27060.75, stopPrice: 26936, targetPrice: 27299.75,
  currentPrice: 27067.75, openPnl: 14,
};
const trade = { id: identity.positionId, symbol: 'MNQ', side: 'LONG', quantity: 1, status: 'OPEN', openedAt: live(0) };

test('every accepted observation commits a strictly higher revision; rejected ones commit nothing', async () => {
  const runtime = buildRuntime();
  const submit = (secs, observer) => runtime.ingestTradingObservation({ connection: 'OBSERVING', observedAt: live(secs), observer }, { durableTrades: false });
  const s1 = await submit(1, identity);
  const s2 = await submit(2, { ...identity, currentPrice: 27070 });
  assert.ok(s1.authority.revision >= 1);
  assert.equal(s2.authority.revision, s1.authority.revision + 1);
  assert.equal(s2.authority.epoch, s1.authority.epoch);

  const duplicate = await submit(2, { ...identity, currentPrice: 27070 });
  assert.equal(duplicate.authority.revision, s2.authority.revision, 'identical repeat is a no-op');

  const stale = await submit(1, { ...identity, currentPrice: 27000 });
  assert.equal(stale.authority.revision, s2.authority.revision, 'reordered older reading rejected');
  assert.equal(stale.observer.currentPrice, 27070);

  const future = await runtime.ingestTradingObservation({ connection: 'OBSERVING', observedAt: new Date(now + 3_600_000).toISOString(), observer: { ...identity, side: 'SHORT' } });
  assert.equal(future.authority.revision, s2.authority.revision, 'far-future clock is a conflict, not a state');
  assert.equal(future.observer.side, 'LONG');

  const health = runtime.tradingAuthorityHealth();
  assert.equal(health.rejected.DUPLICATE, 1);
  assert.equal(health.rejected.STALE, 1);
  assert.equal(health.rejected.FUTURE, 1);
  assert.equal(health.lastRejection.reason, 'FUTURE');
});

test('trade identity and the revision survive disconnect, order modification and restart', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'jarvis-stage04-'));
  const saved = process.env.JARVIS_TRADING_CHECKPOINT_DIR;
  process.env.JARVIS_TRADING_CHECKPOINT_DIR = directory;
  t.after(async () => {
    if (saved === undefined) delete process.env.JARVIS_TRADING_CHECKPOINT_DIR;
    else process.env.JARVIS_TRADING_CHECKPOINT_DIR = saved;
    await rm(directory, { recursive: true });
  });
  let runtime = buildRuntime(checkpoint);
  const submit = (secs, observer, extra = {}) => runtime.ingestTradingObservation(
    { connection: 'OBSERVING', observedAt: live(secs), observer, trades: [trade], ...extra }, { durableTrades: false });

  const opened = await submit(1, identity);
  assert.equal(opened.observer.positionId, identity.positionId);

  // Stop moved into profit: an order modification, same position.
  const moved = await submit(2, { ...identity, stopPrice: 27070 });
  assert.equal(moved.observer.positionId, identity.positionId);
  assert.equal(moved.observer.stopPrice, 27070);
  assert.ok(moved.authority.revision > opened.authority.revision);

  // Observer disconnects: connection health changes, the position does not.
  const disconnected = await runtime.ingestTradingObservation({ connection: 'DISCONNECTED', observedAt: live(3) }, { durableTrades: false });
  assert.equal(disconnected.account.connection, 'DISCONNECTED');
  assert.equal(disconnected.observer.positionId, identity.positionId);
  assert.equal(disconnected.observer.status, 'OPEN');

  // Server restart: a fresh runtime reads the durable checkpoint.
  runtime = buildRuntime(checkpoint);
  const restarted = await runtime.getTradingState();
  assert.equal(restarted.observer.positionId, identity.positionId);
  assert.equal(restarted.observer.stopPrice, 27070);
  assert.notEqual(restarted.authority.epoch, disconnected.authority.epoch, 'the restarted process serves under its own epoch at once');
  assert.equal(restarted.authority.revision, disconnected.authority.revision, 'no revision lost');
  assert.equal(authority.acceptsAuthority(disconnected.authority, restarted.authority), true, 'open screens move to the recovered state');

  const resumed = await submit(4, { ...identity, stopPrice: 27070, currentPrice: 27080 });
  assert.equal(resumed.authority.revision, restarted.authority.revision + 1, 'revisions keep increasing after restart');
  assert.equal(resumed.authority.epoch, restarted.authority.epoch, 'one epoch per server process');
  assert.equal(authority.acceptsAuthority(disconnected.authority, resumed.authority), true, 'clients accept the first commit after restart');
  assert.equal(resumed.observer.positionId, identity.positionId);

  // A late reading from before the restart cannot move the state backwards.
  const late = await submit(2, { ...identity, stopPrice: 26936 });
  assert.equal(late.authority.revision, resumed.authority.revision);
  assert.equal(late.observer.stopPrice, 27070);
});

test('browser or cloud snapshots can never replace the server trading state', async () => {
  const runtime = buildRuntime();
  const submit = (secs, observer, connection = 'OBSERVING') => runtime.ingestTradingObservation({ connection, observedAt: live(secs), observer });
  // Even with no position and the server showing DISCONNECTED (the old restore condition).
  const current = await submit(1, { status: 'FLAT', intentState: 'NONE' }, 'DISCONNECTED');
  const snapshot = {
    ...current, authority: { epoch: 'foreign', revision: 9999, committedAt: live(50) },
    account: { ...current.account, connection: 'OBSERVING', lastObservedAt: live(50) },
    observer: { ...current.observer, status: 'OPEN', side: 'SHORT', symbol: 'MNQ' },
  };
  const after = await runtime.restoreTradingState(snapshot);
  assert.equal(after.account.connection, 'DISCONNECTED');
  assert.equal(after.observer.status, 'FLAT');
  assert.deepEqual(after.authority, current.authority);
  await assert.rejects(() => runtime.restoreTradingState({ version: 2 }));
});

test('every trading page reads the shared authoritative feed', () => {
  const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
  for (const page of ['../app/trading-cockpit.tsx', '../app/agents-floor.tsx', '../app/domain-goals.tsx', '../app/jarvis-cloud-bridge.tsx']) {
    const source = read(page);
    assert.match(source, /use-trading-state/, page);
    assert.doesNotMatch(source, /fetch\("\/api\/trading\/state"/, page + ' polls the state endpoint directly');
  }
  const restore = read('../app/api/system/restore/route.ts');
  assert.doesNotMatch(restore, /restoreTradingState/, 'restore route never writes trading state');
  const bridge = read('../app/jarvis-cloud-bridge.tsx');
  assert.doesNotMatch(bridge, /trading: runtimeByKey\.get/, 'cloud bridge never sends trading snapshots to restore');
});

/* ---------------- review fixes ---------------- */

test('repeated readings without their own timestamp are heartbeats, not duplicates', async () => {
  const runtime = buildRuntime();
  const body = { connection: 'OBSERVING', observer: { status: 'FLAT', intentState: 'NONE' } };
  const a = await runtime.ingestTradingObservation(body);
  const b = await runtime.ingestTradingObservation(body);
  assert.equal(b.rejectedObservation, undefined);
  assert.equal(b.authority.revision, a.authority.revision + 1);
  assert.ok(Date.parse(b.account.lastObservedAt) >= Date.parse(a.account.lastObservedAt));
  const stamped = { ...body, observedAt: new Date(Date.now() + 1000).toISOString() };
  await runtime.ingestTradingObservation(stamped);
  const repeat = await runtime.ingestTradingObservation(stamped);
  assert.equal(repeat.rejectedObservation, 'DUPLICATE', 'rejections are reported to the caller');
});

test('no protective order on screen means no order freshness', () => {
  const f = authority.tradingFreshness({ observer: { status: 'OPEN', detailsObservedAt: at(1), protectiveOrders: [] } }, T0 + 2_000);
  assert.equal(f.orders.state, 'NONE');
});

test('a reader cannot overwrite the first committed observation with a second initial state', async () => {
  const runtime = buildRuntime();
  const [read, ingested] = await Promise.all([
    runtime.getTradingState(),
    runtime.ingestTradingObservation({ connection: 'OBSERVING', observedAt: live(600), observer: identity }),
  ]);
  const after = await runtime.getTradingState();
  assert.equal(after.authority.epoch, ingested.authority.epoch, 'one lineage');
  assert.equal(after.authority.epoch, read.authority.epoch);
  assert.ok(after.authority.revision >= ingested.authority.revision);
  assert.equal(after.account.connection, 'OBSERVING');
});

test('same-revision reads refresh read-time fields and failures are visible to every screen', () => {
  const source = readFileSync(new URL('../app/use-trading-state.ts', import.meta.url), 'utf8');
  assert.match(source, /else if \(sameRevision\) snapshot = \{ data: next,/);
  assert.match(source, /return snapshot\.error \? null : snapshot\.data;/);
});

/* ---------------- independent review fixes (Codex, 2026-12-02) ---------------- */

test('a reading whose checkpoint cannot be saved is not published; the next saved reading recovers', async () => {
  let failing = true;
  const writes = [];
  const runtime = buildRuntime({
    readTradingCheckpoint: async () => null,
    writeTradingCheckpoint: async (state) => { writes.push(state.authority.revision); return failing ? 'FAILED' : 'SAVED'; },
  });
  failing = false;
  const open = await runtime.ingestTradingObservation({ connection: 'OBSERVING', observedAt: live(700), observer: identity }, { durableTrades: false });
  failing = true;
  const exit = await runtime.ingestTradingObservation({ connection: 'OBSERVING', observedAt: live(701), observer: { ...identity, currentPrice: 27100 } }, { durableTrades: false });
  assert.equal(exit.rejectedObservation, 'NOT_DURABLE');
  assert.equal(exit.authority.revision, open.authority.revision, 'nothing published');
  assert.equal(writes.filter((r) => r === open.authority.revision + 1).length, 2, 'one retry before giving up');
  const shown = await runtime.getTradingState();
  assert.equal(shown.authority.revision, open.authority.revision, 'every screen keeps the last saved state');
  assert.equal(shown.observer.currentPrice, identity.currentPrice);
  const health = runtime.tradingAuthorityHealth();
  assert.equal(health.checkpointFailures, 1);
  assert.equal(health.rejected.NOT_DURABLE, 1);
  assert.ok(health.lastCheckpointFailureAt);
  failing = false;
  const retried = await runtime.ingestTradingObservation({ connection: 'OBSERVING', observedAt: live(702), observer: { ...identity, currentPrice: 27100 } }, { durableTrades: false });
  assert.equal(retried.rejectedObservation, undefined);
  assert.equal(retried.authority.revision, open.authority.revision + 1, 'the next frame publishes the change once saved');
});

test('restart: the recovered state is served under the new epoch at once, so an open screen moves to it', async () => {
  const saved = { version: 1, account: { lastObservedAt: live(10), connection: 'OBSERVING' }, openTrades: [], recentTrades: [],
    activeGoal: { title: 'PASS CURRENT ACCOUNT', status: 'ACTIVE', progress: null, nextRightStep: '' },
    guardrails: { rules: { maxTradesPerDay: 2, riskTargetDollars: 500 }, todayTradeCount: 0, remainingTrades: 2, plannedRisk: null, activeAlert: null, eventsToday: [] },
    journalCount: 0, today: { trades: 0, wins: 0, losses: 0, realizedPnl: 0 }, note: '',
    observer: { ...identity, observedAt: live(10) },
    authority: { epoch: 'previous-boot', revision: 40, committedAt: live(10) } };
  // A screen still shows revision 41 from before the restart, which was never saved.
  const screen = { epoch: 'previous-boot', revision: 41, committedAt: live(11) };
  const runtime = buildRuntime({ readTradingCheckpoint: async () => saved, writeTradingCheckpoint: async () => 'SAVED' });
  const served = await runtime.getTradingState();
  assert.notEqual(served.authority.epoch, 'previous-boot', 'new epoch before any new observation');
  assert.equal(served.authority.revision, 40, 'revisions keep counting from the checkpoint');
  assert.equal(authority.acceptsAuthority(screen, served.authority), true, 'the open screen accepts the recovered state');
  const again = await runtime.getTradingState();
  assert.deepEqual(again.authority, served.authority, 'stable between reads');
  const next = await runtime.ingestTradingObservation({ connection: 'OBSERVING', observedAt: live(12), observer: { ...identity, currentPrice: 27090 } }, { durableTrades: false });
  assert.equal(next.authority.epoch, served.authority.epoch);
  assert.equal(next.authority.revision, 41);
});

test('startup: a reader and an ingest both wait for the checkpoint, so an older cached copy is never built on', async () => {
  const diskState = { version: 1, account: { lastObservedAt: live(10), connection: 'OBSERVING' }, openTrades: [], recentTrades: [],
    activeGoal: { title: 'PASS CURRENT ACCOUNT', status: 'ACTIVE', progress: null, nextRightStep: '' },
    guardrails: { rules: { maxTradesPerDay: 2, riskTargetDollars: 500 }, todayTradeCount: 0, remainingTrades: 2, plannedRisk: null, activeAlert: null, eventsToday: [] },
    journalCount: 0, today: { trades: 0, wins: 0, losses: 0, realizedPnl: 0 }, note: '',
    observer: { ...identity, observedAt: live(10), positionObservedAt: live(10), confidence: 1, evidence: [] },
    authority: { epoch: 'previous-boot', revision: 40, committedAt: live(10) } };
  const olderCache = new Map([['jarvis:runtime:trading:v1', { ...diskState, observer: { status: 'FLAT' }, authority: { epoch: 'previous-boot', revision: 12, committedAt: live(5) } }]]);
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const runtime = buildRuntime({ readTradingCheckpoint: async () => { await gate; return diskState; }, writeTradingCheckpoint: async () => 'SAVED' }, olderCache);
  const reader = runtime.getTradingState();
  const ingest = runtime.ingestTradingObservation({ connection: 'OBSERVING', observedAt: live(11), observer: { ...identity, currentPrice: 27080 } }, { durableTrades: false });
  release();
  const [read, committed] = await Promise.all([reader, ingest]);
  assert.equal(read.authority.revision, 40, 'reader sees the checkpoint, not the older cache');
  assert.equal(committed.authority.revision, 41, 'the ingest builds on the checkpoint revision');
  assert.equal(committed.observer.positionId, identity.positionId, 'the confirmed position is not lost');
});
