import test from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as lock from '../lib/finance-lock.ts';
import { weekByDay, nyDateKey } from '../lib/trading-week.ts';

test('finance passcode is stored only as a salted hash and checked in constant time', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'jarvis-finance-lock-'));
  t.after(() => rm(dir, { recursive: true }));
  const path = join(dir, 'finance-lock.json');
  assert.equal(await lock.readLock(path), null);
  const stored = lock.hashPin('4821');
  await lock.writeLock(stored, path);
  const read = await lock.readLock(path);
  assert.ok(read && !JSON.stringify(read).includes('4821'), 'passcode never stored in clear');
  assert.equal(lock.pinMatches('4821', read), true);
  assert.equal(lock.pinMatches('4822', read), false);
  assert.equal(lock.pinMatches('48', read), false, 'too short');
  assert.equal(lock.pinMatches('abcd', read), false);
  assert.notEqual(lock.hashPin('4821').hash, stored.hash, 'salted');
  if (process.platform !== 'win32') assert.equal((await stat(path)).mode & 0o777, 0o600);
});

test('wrong finance passcodes are rate limited', () => {
  lock.clearAttempts();
  const now = Date.now();
  for (let i = 0; i < 5; i++) { assert.equal(lock.tooManyAttempts(now), false); lock.recordFailedAttempt(now); }
  assert.equal(lock.tooManyAttempts(now), true);
  assert.equal(lock.tooManyAttempts(now + 5 * 60_000 + 1), false, 'window expires');
  lock.clearAttempts();
});

// Wednesday Dec 2 2026, 10:00 New York.
const now = new Date('2026-12-02T15:00:00Z');

test('THIS WEEK uses calendar entries, falling back to observed closes, Monday to Friday New York', () => {
  assert.equal(nyDateKey(new Date('2026-12-02T03:00:00Z')), '2026-12-01', 'late evening NY is still the previous day');
  const trades = [
    { status: 'CLOSED', closedAt: '2026-11-30T16:00:00Z', realizedPnl: 120 },   // Mon, observed only
    { status: 'CLOSED', closedAt: '2026-12-01T16:00:00Z', realizedPnl: -50 },   // Tue, calendar overrides
    { status: 'OPEN', closedAt: null, realizedPnl: null },
    { status: 'CLOSED', closedAt: '2026-11-27T16:00:00Z', realizedPnl: 999 },   // previous week
  ];
  const calendar = { '2026-12-01': 300, '2026-12-02': 75, '2026-11-26': 5000 };
  const week = weekByDay(trades, calendar, now);
  assert.deepEqual(week.days.map((d) => d.key), ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04']);
  assert.deepEqual(week.days.map((d) => d.pnl), [120, 300, 75, null, null]);
  assert.deepEqual(week.days.map((d) => d.source), ['OBSERVED', 'CALENDAR', 'CALENDAR', null, null]);
  assert.equal(week.days[2].isToday, true);
  assert.equal(week.total, 495);
});

test('without calendar access the week shows observed closes only', () => {
  const week = weekByDay([{ status: 'CLOSED', closedAt: '2026-12-02T14:00:00Z', realizedPnl: 40 }], null, now);
  assert.equal(week.total, 40);
  assert.equal(week.days[2].source, 'OBSERVED');
});

test('a week with no calendar entries and no observed closes shows an unknown total, not $0.00', () => {
  const week = weekByDay([], {}, now);
  assert.equal(week.total, null);
  assert.ok(week.days.every((d) => d.pnl === null));
});

test('review fixes are in place: rejected frames, hidden unlock, verified calendar access', () => {
  const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
  const route = read('../app/api/trading/observe-frame/route.ts');
  assert.doesNotMatch(route, /accepted: true/, 'observe-frame never claims a rejected reading was accepted');
  assert.match(read('../app/finance-lock.tsx'), /document\.hidden \|\| hiddenDuringCheck\.current/);
  assert.match(read('../app/trading-account-manager.tsx'), /calendarLocked = !\(user && cloudReady && workspaceId\)/);
  assert.doesNotMatch(read('../app/api/trading/state/route.ts'), /\.\.\.state,/, 'internal fingerprint not exposed');
});
