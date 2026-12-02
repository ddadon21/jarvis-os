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

test('D1/D2: the chart risk chip wins over a GC estimate and exposes the MGC misread', () => {
  const estimate = 12.5 * 100 * 4; // what the GC point value gives
  const r = risk.reconcileRisk({ ...recorded, chartRisk: 524, estimatedRisk: estimate, pointValueOf: pv });
  assert.equal(r.risk, 524);
  assert.equal(r.source, 'CHART');
  assert.equal(r.mismatch.estimatedRisk, 5000);
  assert.equal(r.mismatch.likelySymbol, 'MGC', 'chip implies ~$10.48/pt: micro gold');
  assert.equal(r.mismatch.impliedPointValue, 10.48);
});

test('chart and estimate that agree (fees, rounding) are not a mismatch; no chip falls back to the estimate', () => {
  assert.equal(risk.reconcileRisk({ ...recorded, symbol: 'MGC', chartRisk: 524, estimatedRisk: 500, pointValueOf: pv }).mismatch, null);
  const est = risk.reconcileRisk({ ...recorded, chartRisk: null, estimatedRisk: 500, pointValueOf: pv });
  assert.deepEqual([est.risk, est.source], [500, 'ESTIMATED']);
  const none = risk.reconcileRisk({ ...recorded, chartRisk: null, estimatedRisk: null, pointValueOf: pv });
  assert.deepEqual([none.risk, none.source], [null, null], 'unknown stays unknown');
  const odd = risk.reconcileRisk({ ...recorded, chartRisk: 2000, estimatedRisk: 5000, pointValueOf: pv });
  assert.equal(odd.mismatch.likelySymbol, null, 'a mismatch that matches no sibling flags without guessing a symbol');
});

test('D1/D2 through the runtime: no $5,000 risk and no false alert from the recorded draft', async () => {
  const runtime = buildRuntime(1000);
  let s;
  for (let i = 0; i <= 15; i += 5) s = await runtime.ingestTradingObservation({ connection: 'OBSERVING', observedAt: at(i), observer: recorded });
  assert.equal(s.guardrails.plannedRisk, 524);
  assert.equal(s.guardrails.plannedRiskSource, 'CHART');
  assert.equal(s.guardrails.riskMismatch.likelySymbol, 'MGC');
  assert.equal(s.guardrails.activeAlert, null, '$524 is inside a $1,000 target; the GC estimate would have alerted');
});

test('D3: a draft ticket being edited raises no risk alert; one that holds still for 10s raises one', async () => {
  const runtime = buildRuntime(500);
  const send = (secs, o) => runtime.ingestTradingObservation({ connection: 'OBSERVING', observedAt: at(secs), observer: { ...recorded, riskUsd: null, symbol: 'MGC', ...o } });
  // Recorded pattern: values and side flipping while the ticket is prepared.
  const edits = [
    [0, { side: 'LONG', quantity: 4, stopPrice: 3600 }], [3, { side: 'SHORT', quantity: 4, stopPrice: 3700 }],
    [6, { side: 'LONG', quantity: 8, stopPrice: 3600 }], [9, { side: 'LONG', quantity: 8, stopPrice: 3610 }],
  ];
  for (const [secs, o] of edits) {
    const s = await send(secs, o);
    assert.equal(s.guardrails.activeAlert, null, `no alert while editing (t=${secs}s)`);
    assert.ok(s.guardrails.plannedRisk > 500, 'risk is still shown');
  }
  assert.equal((await send(15, { side: 'LONG', quantity: 8, stopPrice: 3610 })).guardrails.activeAlert, null, 'held 6s: not yet');
  const held = await send(20, { side: 'LONG', quantity: 8, stopPrice: 3610 });
  assert.equal(held.guardrails.activeAlert?.rule, 'RISK_LIMIT', 'held 11s: alert');
  assert.match(held.guardrails.activeAlert.message, /estimated/);
  assert.equal(held.guardrails.eventsToday.filter((e) => e.rule === 'RISK_LIMIT').length, 1, 'one alert, not one per edit');
});

test('D3: a working order alerts at once', async () => {
  const runtime = buildRuntime(500);
  const s = await runtime.ingestTradingObservation({ connection: 'OBSERVING', observedAt: at(0), observer: { ...recorded, symbol: 'MGC', status: 'PENDING', intentState: 'ORDER_WORKING', riskUsd: 524 } });
  assert.equal(s.guardrails.activeAlert?.rule, 'RISK_LIMIT');
  assert.match(s.guardrails.activeAlert.message, /from the chart/);
});

test('D4: a draft last seen hours ago is not shown as an order being prepared now', () => {
  const now = Date.parse('2026-12-02T04:47:00Z');
  const observer = { status: 'UNKNOWN', intentState: 'PREPARING', observedAt: '2026-12-02T02:17:58Z' };
  assert.equal(phase.observerPhase(observer, now), 'WAITING');
  assert.equal(phase.observerPhase({ ...observer, observedAt: new Date(now - 10_000).toISOString() }, now), 'PREPARING_ORDER');
  assert.equal(phase.observerPhase({ ...observer, observedAt: null }, now), 'PREPARING_ORDER', 'legacy reads without a time keep their phase');
  assert.equal(phase.observerPhase({ status: 'PENDING', intentState: 'ORDER_WORKING', observedAt: '2026-12-02T02:17:58Z' }, now), 'PENDING_ORDER', 'a working order stays an order; its freshness shows separately');
});

/* ---------------- independent review (Codex) of 177ee94: regressions ---------------- */
import * as frames from '../lib/trading-frame.ts';

const mgcTicket = { ...recorded, symbol: 'MGC', riskUsd: 524 };

test('review #1: a chart chip read on one ticket never prices another (GC working order after an MGC ticket)', async () => {
  const runtime = buildRuntime(1000);
  await runtime.ingestTradingObservation({ connection: 'OBSERVING', observedAt: at(0), observer: mgcTicket });
  // The next read is a GC working order; the chip field is omitted, so the runtime carries the old $524.
  const { riskUsd: _omitted, ...gcOrder } = { ...recorded, symbol: 'GC', status: 'PENDING', intentState: 'ORDER_WORKING' };
  const s = await runtime.ingestTradingObservation({ connection: 'OBSERVING', observedAt: at(2), observer: gcOrder });
  assert.equal(s.guardrails.plannedRisk, 5000, 'the GC estimate, not the MGC ticket chip');
  assert.equal(s.guardrails.plannedRiskSource, 'ESTIMATED');
  assert.equal(s.guardrails.riskMismatch, null, 'no SYMBOL CHECK from another ticket\'s chip');
  assert.equal(s.guardrails.activeAlert?.rule, 'RISK_LIMIT', 'the real $5,000 risk is warned at a $1,000 target');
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

test('review #1: a chip older than 45 s is not chart evidence, even on the same ticket', async () => {
  const runtime = buildRuntime(1000);
  const first = await runtime.ingestTradingObservation({ connection: 'OBSERVING', observedAt: at(0), observer: { ...recorded, status: 'PENDING', intentState: 'ORDER_WORKING' } });
  assert.equal(first.guardrails.plannedRiskSource, 'CHART');
  // An inconclusive upload re-sends the previous reading with its original stamps, 60 s later.
  const resent = await runtime.ingestTradingObservation({ connection: 'OBSERVING', observedAt: at(60), observer: { ...first.observer } });
  assert.equal(resent.guardrails.plannedRiskSource, 'ESTIMATED', 'old chip no longer counts');
  assert.equal(resent.guardrails.plannedRisk, 5000);
});

test('review #2: UNKNOWN + ORDER_WORKING is a working order for alerts too (same predicate as the phase)', async () => {
  const runtime = buildRuntime(500);
  const s = await runtime.ingestTradingObservation({ connection: 'OBSERVING', observedAt: at(0), observer: { ...mgcTicket, status: 'UNKNOWN', intentState: 'ORDER_WORKING' } });
  assert.equal(phase.observerPhase(s.observer, Date.parse(at(0))), 'PENDING_ORDER');
  assert.equal(s.guardrails.activeAlert?.rule, 'RISK_LIMIT', '$524 over a $500 target is warned');
});

test('review #3: re-sent old readings do not complete the 10 s draft timer; gaps restart it', async () => {
  const runtime = buildRuntime(500);
  const draft = { ...mgcTicket, status: 'UNKNOWN', intentState: 'PREPARING' };
  const first = await runtime.ingestTradingObservation({ connection: 'OBSERVING', observedAt: at(0), observer: draft });
  for (const secs of [4, 8, 11, 14]) {
    const s = await runtime.ingestTradingObservation({ connection: 'OBSERVING', observedAt: at(secs), observer: { ...first.observer } });
    assert.equal(s.guardrails.activeAlert, null, `one real reading, re-sent at ${secs}s: no alert`);
  }
  // A fresh confirming reading 15 s after the first: now it is a stable draft.
  const confirmed = await runtime.ingestTradingObservation({ connection: 'OBSERVING', observedAt: at(15), observer: draft });
  assert.equal(confirmed.guardrails.activeAlert?.rule, 'RISK_LIMIT');

  const other = buildRuntime(500);
  await other.ingestTradingObservation({ connection: 'OBSERVING', observedAt: at(0), observer: draft });
  const afterGap = await other.ingestTradingObservation({ connection: 'OBSERVING', observedAt: at(30), observer: draft });
  assert.equal(afterGap.guardrails.activeAlert, null, 'a 30 s evidence gap restarts the timer');
  assert.equal(afterGap.guardrails.draft.reads, 1);
});

/* ---------------- Codex re-review of 97d3531: regressions ---------------- */

test('re-review #1 / 3rd review #3: chip at 0 s, chipless reading at 4 s, held at 48 s', async () => {
  const runtime = buildRuntime(1000);
  const gcOrder = { ...recorded, symbol: 'GC', status: 'PENDING', intentState: 'ORDER_WORKING' };
  const first = await runtime.ingestTradingObservation({ connection: 'OBSERVING', observedAt: at(0), observer: { ...gcOrder, riskUsd: 524 } });
  assert.equal(first.guardrails.plannedRiskSource, 'CHART');
  const { riskUsd: _none, ...chipless } = gcOrder;
  const s4 = await runtime.ingestTradingObservation({ connection: 'OBSERVING', observedAt: at(4), observer: chipless });
  assert.equal(s4.guardrails.plannedRiskSource, 'ESTIMATED', 'the 0 s chip does not price the 4 s reading');
  assert.equal(s4.guardrails.activeAlert?.rule, 'RISK_LIMIT', 'the $5,000 estimate is warned at once, on a current reading');
  // Held at 48 s: an inconclusive upload re-sends the 4 s reading (44 s old, still current).
  const s48 = await runtime.ingestTradingObservation({ connection: 'OBSERVING', observedAt: at(48), observer: { ...s4.observer } });
  assert.equal(s48.guardrails.plannedRisk, 5000);
  assert.equal(s48.guardrails.activeAlert?.rule, 'RISK_LIMIT', 'display and warning agree while the reading is current');
  // Held at 50 s: the 4 s reading is now 46 s old. Not current: no warning (and the cockpit blanks the risk).
  const s50 = await runtime.ingestTradingObservation({ connection: 'OBSERVING', observedAt: at(50), observer: { ...s4.observer } });
  assert.equal(s50.guardrails.activeAlert, null);
});

test('re-review #2: a chip never survives the end of its ticket, even for a new ticket with identical terms', async () => {
  const runtime = buildRuntime(450);
  const draft = { ...recorded, symbol: 'MGC', status: 'UNKNOWN', intentState: 'PREPARING', riskUsd: 400 };
  await runtime.ingestTradingObservation({ connection: 'OBSERVING', observedAt: at(0), observer: draft });
  const flat = await runtime.ingestTradingObservation({ connection: 'OBSERVING', observedAt: at(2), observer: { status: 'FLAT', intentState: 'NONE', confidence: 0.9, evidence: [] } });
  assert.equal(flat.observer.riskUsd, null, 'cleared when the ticket ended');
  const { riskUsd: _none, ...sameTerms } = { ...draft, status: 'PENDING', intentState: 'ORDER_WORKING' };
  const s = await runtime.ingestTradingObservation({ connection: 'OBSERVING', observedAt: at(4), observer: sameTerms });
  assert.equal(s.guardrails.plannedRiskSource, 'ESTIMATED');
  assert.equal(s.guardrails.plannedRisk, 500);
  assert.equal(s.guardrails.activeAlert?.rule, 'RISK_LIMIT', '$500 estimate over a $450 target is warned');
});

test('re-review #3: a stale draft never raises a new warning when its chip expires', async () => {
  const runtime = buildRuntime(1000);
  const draft = { ...recorded, symbol: 'GC', status: 'UNKNOWN', intentState: 'PREPARING', riskUsd: 524 };
  await runtime.ingestTradingObservation({ connection: 'OBSERVING', observedAt: at(0), observer: draft });
  const stable = await runtime.ingestTradingObservation({ connection: 'OBSERVING', observedAt: at(11), observer: draft });
  assert.equal(stable.guardrails.activeAlert, null, '$524 chart risk is inside $1,000');
  // An inconclusive upload re-sends the 11 s reading at 60 s, after the chip expired.
  const resent = await runtime.ingestTradingObservation({ connection: 'OBSERVING', observedAt: at(60), observer: { ...stable.observer } });
  assert.equal(resent.guardrails.plannedRiskSource, 'ESTIMATED');
  assert.equal(resent.guardrails.activeAlert, null, 'no fresh ticket reading: no new warning');
  assert.equal(phase.observerPhase(resent.observer, Date.parse(at(60))), 'WAITING');
});

/* ---------------- Codex third review (4a21106): regressions ---------------- */

test('3rd review #1: a chip never comes back when the ticket changes and returns to the same terms', async () => {
  const runtime = buildRuntime(450);
  const order = { ...recorded, symbol: 'MGC', status: 'PENDING', intentState: 'ORDER_WORKING' };
  const s0 = await runtime.ingestTradingObservation({ connection: 'OBSERVING', observedAt: at(0), observer: { ...order, riskUsd: 400 } });
  assert.equal(s0.guardrails.plannedRisk, 400);
  const { riskUsd: _none, ...chipless } = order;
  const s2 = await runtime.ingestTradingObservation({ connection: 'OBSERVING', observedAt: at(2), observer: { ...chipless, quantity: 8 } });
  assert.equal(s2.guardrails.plannedRiskSource, 'ESTIMATED');
  const s4 = await runtime.ingestTradingObservation({ connection: 'OBSERVING', observedAt: at(4), observer: chipless });
  assert.equal(s4.guardrails.plannedRiskSource, 'ESTIMATED', 'the old $400 chip is not reused');
  assert.equal(s4.guardrails.plannedRisk, 500);
  assert.equal(s4.guardrails.activeAlert?.rule, 'RISK_LIMIT', '$500 over a $450 target is warned');
});

test('3rd review #2: FLAT with a visible draft keeps the chip read on that draft', async () => {
  const runtime = buildRuntime(1000);
  const draft = { ...recorded, symbol: 'GC', status: 'FLAT', intentState: 'PREPARING', riskUsd: 524 };
  await runtime.ingestTradingObservation({ connection: 'OBSERVING', observedAt: at(0), observer: draft });
  const s = await runtime.ingestTradingObservation({ connection: 'OBSERVING', observedAt: at(11), observer: draft });
  assert.equal(phase.observerPhase(s.observer, Date.parse(at(11))), 'PREPARING_ORDER');
  assert.equal(s.guardrails.plannedRiskSource, 'CHART');
  assert.equal(s.guardrails.plannedRisk, 524);
  assert.equal(s.guardrails.activeAlert, null, '$524 chart risk is inside $1,000: no false warning');
});
