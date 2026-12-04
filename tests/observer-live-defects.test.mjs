// Observer live-evidence defects D1–D4 (founder's /api/trading/state, 2026-12-02, GC/MGC order
// preparation, Observer 1.1.21). Synthetic replay of the recorded values only: no live
// Observer, broker or order interaction.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import * as authority from '../lib/trading-authority.ts';
import * as session from '../lib/trading-session.ts';
import * as phase from '../lib/trading-phase.ts';
import * as risk from '../lib/trading-risk-evidence.ts';

function buildRuntime(riskTargetDollars = 500) {
  const rules = { pointValues: {}, maxTradesPerDay: 2, riskTargetDollars };
  const mocks = {
    './runtime-cache': { getCache: () => new Map() },
    './jarvis-runtime': { appendRuntimeEvent: async () => {}, createRuntimeEvent: (e) => e },
    './notify': { notifySoon() {} },
    './trading-session': session,
    './trading-rules': { cachedTradingRules: () => rules, getTradingRules: async () => rules },
    './trading-store': { persistTradingTransition: async () => {} },
    './trading-phase': phase,
    './trading-risk-evidence': risk,
    './trading-checkpoint': { readTradingCheckpoint: async () => null, writeTradingCheckpoint: async () => 'NOT_CONFIGURED' },
    './trading-authority': authority,
  };
  const code = ts.transpileModule(readFileSync(new URL('../lib/trading-runtime.ts', import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  runInNewContext(code, { exports, require: (name) => { assert.ok(name in mocks, name); return mocks[name]; } });
  return exports;
}

const base = Date.now() - 300_000;
const at = (secs) => new Date(base + secs * 1000).toISOString();
// Recorded: symbol read as GC, 4 contracts, buy stop 3649.5, stop 3637, chart risk chip $524.
const recorded = { status: 'UNKNOWN', intentState: 'PREPARING', symbol: 'GC', side: 'LONG', quantity: 4, orderType: 'STOP', entryPrice: 3649.5, stopPrice: 3637, riskUsd: 524, confidence: 0.9, evidence: [] };
const pv = (s) => session.pointValue(s);

test('D4: a draft last seen hours ago is not shown as an order being prepared now', () => {
  const now = Date.parse('2026-12-02T04:47:00Z');
  const observer = { status: 'UNKNOWN', intentState: 'PREPARING', observedAt: '2026-12-02T02:17:58Z' };
  assert.equal(phase.observerPhase(observer, now), 'WAITING');
  assert.equal(phase.observerPhase({ ...observer, observedAt: new Date(now - 10_000).toISOString() }, now), 'PREPARING_ORDER');
  assert.equal(phase.observerPhase({ ...observer, observedAt: null }, now), 'PREPARING_ORDER', 'legacy reads without a time keep their phase');
  assert.equal(phase.observerPhase({ status: 'PENDING', intentState: 'ORDER_WORKING', observedAt: '2026-12-02T02:17:58Z' }, now), 'PENDING_ORDER', 'a working order stays an order; its freshness shows separately');
});

import * as frames from '../lib/trading-frame.ts';
const mgc = { ...recorded, symbol: 'MGC' };
const send = (runtime, secs, observer) => runtime.ingestTradingObservation({ connection: 'OBSERVING', observedAt: at(secs), observer });

test('symbol check: a chip far off the calculation points to the micro/mini sibling', () => {
  const r = risk.reconcileRisk({ ...recorded, chartRisk: 524, estimatedRisk: 5000, pointValueOf: pv });
  assert.equal(r.mismatch.likelySymbol, 'MGC');
  assert.equal(r.mismatch.impliedPointValue, 10.48);
  assert.equal(risk.reconcileRisk({ ...mgc, chartRisk: 524, estimatedRisk: 500, pointValueOf: pv }).mismatch, null, 'fees/rounding are not a mismatch');
  assert.equal(risk.reconcileRisk({ ...recorded, chartRisk: 2000, estimatedRisk: 5000, pointValueOf: pv }).mismatch.likelySymbol, null, 'no sibling fits: flag without guessing');
});

test('D1/D2 recorded GC draft: the conflicting micro evidence leaves risk and reward unverified', async () => {
  const runtime = buildRuntime(1000);
  const first = await send(runtime, 0, recorded);
  assert.equal(first.guardrails.activeAlert, null, 'a new draft does not raise an active warning');
  const s = await send(runtime, 11, recorded);
  assert.equal(s.guardrails.plannedRisk, null);
  assert.equal(s.guardrails.plannedRiskSource, null);
  assert.equal(s.guardrails.financials.initialRisk, null);
  assert.equal(s.guardrails.riskMismatch.likelySymbol, 'MGC');
  assert.equal(s.guardrails.activeAlert?.rule, 'INSTRUMENT_UNVERIFIED');
  assert.match(s.guardrails.activeAlert.message, /Verify the contract/);
});

test('correctly read MGC: risk $500 by calculation, chip agrees, no symbol check, no warning at $1,000', async () => {
  const runtime = buildRuntime(1000);
  await send(runtime, 0, mgc);
  const s = await send(runtime, 11, mgc);
  assert.equal(s.guardrails.plannedRisk, 500);
  assert.equal(s.guardrails.riskMismatch, null);
  assert.equal(s.guardrails.activeAlert, null);
});

test('a working order with unresolved identity warns immediately without pricing either contract', async () => {
  const runtime = buildRuntime(1000);
  const s = await send(runtime, 0, { ...recorded, status: 'PENDING', intentState: 'ORDER_WORKING' });
  assert.equal(s.observer.symbol, 'GC', 'raw observation is preserved');
  assert.equal(s.guardrails.plannedRisk, null);
  assert.equal(s.guardrails.activeAlert?.rule, 'INSTRUMENT_UNVERIFIED');
});

test('a chip without plausible alternate instrument evidence cannot lower a confirmed risk warning', async () => {
  const s = await send(buildRuntime(1000), 0, { ...recorded, riskUsd: 2000, status: 'PENDING', intentState: 'ORDER_WORKING' });
  assert.equal(s.guardrails.plannedRisk, 5000);
  assert.equal(s.guardrails.activeAlert?.rule, 'RISK_LIMIT');
});

test('a missed chip on the same ticket cannot resolve an instrument conflict', async () => {
  const runtime = buildRuntime(1000);
  const pending = { ...recorded, status: 'PENDING', intentState: 'ORDER_WORKING' };
  await send(runtime, 0, pending);
  const { riskUsd: _none, ...chipless } = pending;
  const unresolved = await send(runtime, 5, chipless);
  assert.equal(unresolved.guardrails.riskMismatch, null, 'old chart amount is not reused');
  assert.equal(unresolved.guardrails.plannedRisk, null);
  const resolved = await send(runtime, 10, { ...pending, riskUsd: 5010 });
  assert.equal(resolved.guardrails.instrumentUnverified, false);
  assert.equal(resolved.guardrails.plannedRisk, 5000);
  assert.equal(resolved.guardrails.activeAlert?.rule, 'RISK_LIMIT');
});

test('D3: a ticket being edited raises no warning; one held 10 s over 2+ readings raises one', async () => {
  const runtime = buildRuntime(500);
  const edits = [[0, { side: 'LONG', quantity: 4, stopPrice: 3600 }], [3, { side: 'SHORT', quantity: 4, stopPrice: 3700 }],
    [6, { side: 'LONG', quantity: 8, stopPrice: 3600 }], [9, { side: 'LONG', quantity: 8, stopPrice: 3610 }]];
  for (const [secs, o] of edits) {
    const s = await send(runtime, secs, { ...mgc, ...o });
    assert.equal(s.guardrails.activeAlert, null, `editing at ${secs}s`);
    assert.ok(s.guardrails.plannedRisk > 500, 'risk still shown');
  }
  assert.equal((await send(runtime, 15, { ...mgc, quantity: 8, stopPrice: 3610 })).guardrails.activeAlert, null, 'held 6 s');
  const held = await send(runtime, 20, { ...mgc, quantity: 8, stopPrice: 3610 });
  assert.equal(held.guardrails.activeAlert?.rule, 'RISK_LIMIT', 'held 11 s');
  assert.equal(held.guardrails.eventsToday.filter((e) => e.rule === 'RISK_LIMIT').length, 1);
});

test('a working order warns at once, including UNKNOWN + ORDER_WORKING (same rule as the phase)', async () => {
  for (const o of [{ status: 'PENDING', intentState: 'ORDER_WORKING' }, { status: 'UNKNOWN', intentState: 'ORDER_WORKING' }]) {
    const s = await send(buildRuntime(450), 0, { ...mgc, ...o });
    assert.equal(phase.observerPhase(s.observer, Date.parse(at(0))), 'PENDING_ORDER');
    assert.equal(s.guardrails.activeAlert?.rule, 'RISK_LIMIT', JSON.stringify(o));
  }
});

test('re-sent old readings never complete the draft timer; a 30 s gap restarts it', async () => {
  const runtime = buildRuntime(450);
  const first = await send(runtime, 0, mgc);
  for (const secs of [4, 8, 11, 14]) assert.equal((await send(runtime, secs, { ...first.observer })).guardrails.activeAlert, null, `re-sent at ${secs}s`);
  assert.equal((await send(runtime, 15, mgc)).guardrails.activeAlert?.rule, 'RISK_LIMIT', 'a fresh confirming reading');
  const other = buildRuntime(450);
  await send(other, 0, mgc);
  const afterGap = await send(other, 30, mgc);
  assert.equal(afterGap.guardrails.activeAlert, null);
  assert.equal(afterGap.guardrails.draft.reads, 1);
});

test('one 45 s window: a held working order warns while its reading is current, not after', async () => {
  const runtime = buildRuntime(450);
  const read = await send(runtime, 4, { ...mgc, status: 'PENDING', intentState: 'ORDER_WORKING' });
  assert.equal((await send(runtime, 48, { ...read.observer })).guardrails.activeAlert?.rule, 'RISK_LIMIT', '44 s old: current');
  assert.equal((await send(runtime, 50, { ...read.observer })).guardrails.activeAlert, null, '46 s old: not current');
});

test('a stale draft re-sent later never raises a new warning', async () => {
  const runtime = buildRuntime(450);
  await send(runtime, 0, mgc);
  const stable = await send(runtime, 11, mgc);
  const resent = await send(runtime, 60, { ...stable.observer });
  assert.equal(resent.guardrails.activeAlert, null);
  assert.equal(phase.observerPhase(resent.observer, Date.parse(at(60))), 'WAITING');
});

test('symbol check uses only a chip from the same reading, and survives FLAT + PREPARING', async () => {
  const runtime = buildRuntime(1000);
  await send(runtime, 0, recorded);
  const { riskUsd: _none, ...chipless } = recorded;
  assert.equal((await send(runtime, 4, chipless)).guardrails.riskMismatch, null, 'no chip in this reading: no symbol check');
  const flatDraft = await send(runtime, 8, { ...recorded, status: 'FLAT', intentState: 'PREPARING' });
  assert.equal(flatDraft.guardrails.riskMismatch?.likelySymbol, 'MGC', 'a visible draft while flat keeps its chip');
  const flat = await send(runtime, 10, { status: 'FLAT', intentState: 'NONE', confidence: 0.9, evidence: [] });
  assert.equal(flat.observer.riskUsd, null, 'cleared when no ticket is on screen');
});

test('the frame merge never carries a chart chip between readings, even for the same ticket', () => {
  const seenAt = '2026-12-02T15:00:00.000Z';
  const previous = { ...recorded, status: 'PENDING', intentState: 'PREPARING', symbol: 'MGC', riskUsd: 524, riskUsdAt: seenAt, riskUsdKey: 'k', observedAt: seenAt, detailsObservedAt: seenAt, evidence: [] };
  const read = (changes) => frames.normalizeFrameRead({ positionStatus: 'PENDING', intentState: 'PREPARING', symbol: 'MGC', side: 'LONG', quantity: 4, orderType: 'STOP', entryPrice: 3649.5, stopPrice: 3637, confidence: 0.9, evidence: [], ...changes });
  const later = '2026-12-02T15:00:02.000Z';
  for (const changes of [{}, { quantity: 8 }, { stopPrice: 3630 }]) {
    assert.equal(frames.mergeSemanticWithPrevious(read(changes), previous, later).riskUsd, null, JSON.stringify(changes));
  }
  assert.equal(frames.mergeSemanticWithPrevious(read({ riskUsd: 530 }), previous, later).riskUsd, 530, 'a chip in this reading is used');
});

