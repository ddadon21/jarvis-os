// Founder plan 1.1: the instrument table JARVIS uses for every dollar figure, locked to CME
// contract specifications (tick size x tick value = dollars per point, per contract).
import test from 'node:test';
import assert from 'node:assert/strict';
import { pointValue, executionInstrument, positionFinancials } from '../lib/trading-session.ts';

const CME = {
  MNQ: [0.25, 0.5, 2], NQ: [0.25, 5, 20], MES: [0.25, 1.25, 5], ES: [0.25, 12.5, 50],
  MYM: [1, 0.5, 0.5], YM: [1, 5, 5], M2K: [0.1, 0.5, 5], RTY: [0.1, 5, 50],
  MCL: [0.01, 1, 100], CL: [0.01, 10, 1000], MGC: [0.1, 1, 10], GC: [0.1, 10, 100],
};

test('dollars per point match CME tick size x tick value for all 12 instruments', () => {
  for (const [symbol, [tick, tickValue, perPoint]] of Object.entries(CME)) {
    assert.equal(pointValue(symbol), perPoint, symbol);
    assert.equal(Math.round((tickValue / tick) * 1e6) / 1e6, perPoint, `${symbol} spec arithmetic`);
  }
});

test('micro and full contracts are never confused by the symbol parser', () => {
  for (const [raw, root] of [['MGCZ2026', 'MGC'], ['GCZ2026', 'GC'], ['MNQ1!', 'MNQ'], ['NQ1!', 'NQ'], ['COMEX:MGCG2027', 'MGC'], ['MCLF2027', 'MCL'], ['CLF2027', 'CL']]) {
    assert.equal(executionInstrument(raw), root, raw);
  }
  assert.equal(executionInstrument('XYZ'), null, 'unknown symbol: no instrument, no dollars');
});

test('risk, reward and P&L are exact for a micro and a full contract', () => {
  const f = (symbol) => positionFinancials({ symbol, side: 'LONG', quantity: 4, entryPrice: 3649.5, marketPrice: 3655.5, stopPrice: 3637, initialStop: 3637, targets: [{ price: 3675.5, quantity: 4 }] });
  const mgc = f('MGC'), gc = f('GC');
  assert.equal(mgc.initialRisk, 500); assert.equal(gc.initialRisk, 5000);
  assert.equal(mgc.unrealizedGross, 240); assert.equal(gc.unrealizedGross, 2400);
  assert.equal(mgc.combinedTargetReward, 1040); assert.equal(gc.combinedTargetReward, 10400);
  const unknown = positionFinancials({ symbol: 'XYZ', side: 'LONG', quantity: 1, entryPrice: 100, marketPrice: 101, stopPrice: 99 });
  assert.equal(unknown.initialRisk, null, 'unknown instrument: no confident dollars');
});
