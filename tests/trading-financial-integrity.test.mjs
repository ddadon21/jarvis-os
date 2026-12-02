import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import * as session from '../lib/trading-session.ts';
import * as phase from '../lib/trading-phase.ts';
import * as riskEvidence from '../lib/trading-risk-evidence.ts';
import * as checkpoint from '../lib/trading-checkpoint.ts';
import * as authority from '../lib/trading-authority.ts';
import { confirmPositionSize, contractQuantity, estimatePnl, executionInstrument, executionPrice, latestObservedMetric, positionFinancials } from '../lib/trading-session.ts';
import { inspectLocalOcrExecution, inspectSemanticExecution, fuseExecutionReads, normalizeFrameRead } from '../lib/trading-frame.ts';

const fixture = {
  symbol: 'MNQ', side: 'LONG', quantity: 1, entryPrice: 27019.50, initialStop: 26910.50,
  stopPrice: 27084.50, marketPrice: 27096.75, targets: [{ price: 27284.25, quantity: 1 }],
};

test('Nov 30 reference gross outcomes distinguish risk, projected stop and remaining downside', () => {
  const m = positionFinancials(fixture);
  assert.equal(m.initialRisk, 218);
  assert.deepEqual(m.targetOutcomes, [529.5]);
  assert.equal(m.combinedTargetReward, 529.5);
  assert.equal(m.initialRewardToRisk.toFixed(2), '2.43');
  assert.equal(m.stopOutcome, 130);
  assert.equal(m.protectedProfit, 130);
  assert.equal(m.unrealizedGross, 154.5);
  assert.equal(m.marketToStopDownside, 24.5);
  assert.equal(positionFinancials({ ...fixture, symbol: 'NQ' }).unrealizedGross, 1545);
  assert.equal(estimatePnl({ ...fixture, exitPrice: fixture.marketPrice }), 154.5);
});

test('long and short bracket calculations preserve sign and unknown fields', () => {
  assert.equal(positionFinancials({ ...fixture, stopPrice: fixture.initialStop }).stopOutcome, -218);
  assert.equal(positionFinancials({ ...fixture, stopPrice: fixture.entryPrice }).stopOutcome, 0);
  const short = positionFinancials({ ...fixture, side: 'SHORT', initialStop: 27128.50, marketPrice: 26942.25,
    stopPrice: 26954.5, targets: [{ price: 26754.75, quantity: 1 }] });
  assert.equal(short.initialRisk, 218);
  assert.equal(short.stopOutcome, 130);
  assert.equal(short.marketToStopDownside, 24.5);
  assert.equal(short.unrealizedGross, 154.5);
  assert.equal(short.combinedTargetReward, 529.5);
  const unknown = positionFinancials({ ...fixture, initialStop: null, stopPrice: null, targets: [] });
  assert.equal(unknown.initialRisk, null);
  assert.equal(unknown.stopOutcome, null);
  assert.equal(unknown.combinedTargetReward, null);
});

test('independent target quantities set gross reward and overallocated targets are unknown', () => {
  const input = { ...fixture, quantity: 3, initialQuantity: 1, targets: [
    { price: 27029.50, quantity: 2 }, { price: 27039.50, quantity: 1 },
  ] };
  const m = positionFinancials(input);
  assert.deepEqual(m.targetOutcomes, [40, 40]);
  assert.equal(m.combinedTargetReward, 80);
  assert.equal(m.initialRisk, 218);
  assert.equal(positionFinancials({ ...input, quantity: 2 }).combinedTargetReward, null);
});

test('invalid size, instrument and tick never produce calculated dollars', () => {
  for (const quantity of [0, 299.05, 27019.5, 1001, NaN, Infinity]) {
    assert.equal(contractQuantity(quantity), null);
    assert.equal(positionFinancials({ ...fixture, quantity }).unrealizedGross, null);
  }
  assert.equal(executionInstrument('CME_MINI:MNQZ6'), 'MNQ');
  assert.equal(executionInstrument('MNQTYPO'), null);
  assert.equal(positionFinancials({ ...fixture, symbol: 'MNQTYPO' }).unrealizedGross, null);
  assert.equal(executionPrice('MNQ', 27019.625), null);
  assert.equal(executionPrice('MNQ', 27019.625, 2), 27019.625);
  assert.equal(positionFinancials({ ...fixture, marketPrice: 27096.10 }).unrealizedGross, null);
});

const at = (seconds) => new Date(Date.UTC(2026, 10, 30, 17, 11, seconds)).toISOString();
test('fresh repeated size evidence confirms actual additions and reductions', () => {
  assert.equal(confirmPositionSize(1, 299.05, at(1), null).quantity, 1);
  const first = confirmPositionSize(1, 3, at(2), null);
  assert.equal(first.quantity, 1);
  assert.equal(confirmPositionSize(1, 3, at(2), first.candidate).quantity, 1);
  assert.equal(confirmPositionSize(1, 3, at(1), first.candidate).quantity, 1);
  assert.equal(confirmPositionSize(1, 3, at(3), first.candidate).quantity, 3);
  const reducing = confirmPositionSize(3, 2, at(4), null);
  assert.equal(confirmPositionSize(3, 2, at(5), reducing.candidate).quantity, 2);
});

test('missing, older and lower-confidence updates keep original price and pnl provenance', () => {
  const seen = { value: 27096.75, at: at(2), source: 'SCREEN_OCR' };
  assert.equal(latestObservedMetric(seen, null), seen);
  assert.equal(latestObservedMetric(seen, { ...seen, value: 1, at: at(1) }), seen);
  assert.equal(latestObservedMetric(seen, { ...seen, value: 1, at: null }), seen);
  assert.equal(latestObservedMetric(seen, { ...seen, value: 1, at: at(3), source: 'CLOUD_VISION' }), seen);
  assert.equal(latestObservedMetric(seen, { ...seen, value: 27097, at: at(4) }).value, 27097);
});

test('protective order quantity cannot fill a rejected or missing position quantity', () => {
  const raw = 'JARVIS_OCR_EXECUTION|STATUS=OPEN|SYMBOL=MNQ|SIDE=LONG|ENTRY=27019.50|QTY=299.05';
  const position = inspectLocalOcrExecution(raw);
  const order = inspectSemanticExecution('Sell 3 MNQZ6 @ 27084.50 Stop\nCancel project order');
  assert.ok(order);
  const fused = fuseExecutionReads(position, order).frame;
  assert.equal(fused.quantity, null);
  assert.equal(fused.side, 'LONG');
  assert.equal(fused.positionStatus, 'OPEN');
  assert.match(fused.evidence.join(' '), /Rejected/);
  assert.equal(inspectLocalOcrExecution(raw.replace('299.05', '3|QTY_SOURCE=BRACKET')).frame.quantity, null);
  assert.equal(normalizeFrameRead({ symbol: 'MNQ', side: 'LONG', positionStatus: 'OPEN', quantity: 299.05 }).quantity, null);
});

function buildRuntime(checkpoints = { readTradingCheckpoint: async () => null, writeTradingCheckpoint: async () => {} }) {
  const cache = new Map();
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

test('runtime holds a confirmed position through corrupt size, order-only reads and a renewed heartbeat', async () => {
  const runtime = buildRuntime();
  const submit = (secs, observer) => runtime.ingestTradingObservation({ connection: 'OBSERVING', observedAt: at(secs), observer });
  const live = {
    status: 'OPEN', intentState: 'POSITION_OPEN', observationSource: 'SCREEN_OCR',
    symbol: 'MNQ', side: 'LONG', quantity: 1, entryPrice: 27019.5,
    initialStop: 26910.5, stopPrice: 27084.5, targetPrice: 27284.25, currentPrice: 27096.75, openPnl: 154.5,
  };
  await submit(0, live);
  const confirmed = await submit(1, live);
  assert.equal(confirmed.observer.status, 'OPEN');
  assert.equal(confirmed.guardrails.financials.initialRisk, 218);
  assert.equal(confirmed.guardrails.financials.stopOutcome, 130);
  const corrupt = await submit(2, { ...live, quantity: 299.05, currentPrice: null, openPnl: 99999, targetPrice: null });
  assert.equal(corrupt.observer.quantity, 1);
  assert.equal(corrupt.observer.openPnl, 154.5);
  assert.equal(corrupt.observer.openPnlAt, at(1));
  assert.equal(corrupt.observer.currentPriceAt, at(1));
  assert.equal(corrupt.guardrails.financials.combinedTargetReward, null);
  const held = await submit(3, { status: 'PENDING', intentState: 'ORDER_WORKING', symbol: 'MNQ', side: 'SHORT', quantity: 3 });
  assert.equal(held.observer.status, 'OPEN');
  assert.equal(held.observer.side, 'LONG');
  assert.equal(held.observer.positionHeld, true);
  assert.equal(held.observer.filledAt, confirmed.observer.filledAt);
  assert.equal(held.observer.currentPriceAt, at(1));
  const late = await submit(2, { ...live, currentPrice: 27077 });
  assert.equal(late.observer.currentPrice, 27096.75);
});

test('durable identity recovers across runtime restart and one matching exit wins over old frames', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'jarvis-lifecycle-test-'));
  const saved = process.env.JARVIS_TRADING_CHECKPOINT_DIR;
  process.env.JARVIS_TRADING_CHECKPOINT_DIR = directory;
  t.after(async () => {
    if (saved === undefined) delete process.env.JARVIS_TRADING_CHECKPOINT_DIR;
    else process.env.JARVIS_TRADING_CHECKPOINT_DIR = saved;
    await rm(directory, { recursive: true });
  });
  let runtime = buildRuntime(checkpoint);
  const identity = { positionId: 'obs-test:continuing', positionDeviceId: 'test-device', positionContract: 'MNQZ2026',
    positionOpenedAt: at(0), observationSource: 'SCREEN_OCR', status: 'OPEN', intentState: 'POSITION_OPEN',
    symbol: 'MNQ', side: 'LONG', quantity: 1, entryPrice: 27019.5 };
  const submit = (secs, observer, trades = []) => runtime.ingestTradingObservation(
    { connection: 'OBSERVING', observedAt: at(secs), observer, trades }, { durableTrades: false });
  const trade = { id: identity.positionId, symbol: 'MNQ', side: 'LONG', quantity: 1, status: 'OPEN', openedAt: at(0) };
  await submit(5, identity, [trade]);
  runtime = buildRuntime(checkpoint);
  const reloaded = await runtime.getTradingState();
  assert.equal(reloaded.observer.positionId, identity.positionId);
  assert.equal(reloaded.observer.filledAt, at(0));
  await submit(6, { ...identity, positionContract: 'MNQH2027', side: 'SHORT' });
  const close = { status: 'FLAT', intentState: 'NONE', closedPositionId: identity.positionId,
    positionClosedAt: at(7), closureEvidence: 'POSITIONS_EMPTY', positionDeviceId: identity.positionDeviceId };
  assert.equal((await submit(7, { ...close, positionDeviceId: 'different-device' })).observer.status, 'OPEN');
  assert.equal((await submit(8, close, [{ ...trade, status: 'CLOSED', closedAt: at(7) }])).observer.status, 'FLAT');
  runtime = buildRuntime(checkpoint);
  const [obsolete, repeat] = await Promise.all([
    submit(9, identity, [trade]), submit(10, close, [{ ...trade, status: 'CLOSED', closedAt: at(7) }]),
  ]);
  assert.equal(obsolete.observer.status, 'FLAT');
  assert.equal(repeat.recentTrades.length, 1);
  assert.equal(repeat.recentTrades[0].id, trade.id);
  assert.equal(repeat.recentTrades[0].exitPrice, null);
  assert.equal(repeat.recentTrades[0].realizedPnl, null);
});
