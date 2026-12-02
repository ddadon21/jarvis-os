import test from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as lock from '../lib/finance-lock.ts';
import { weekByDay, nyDateKey } from '../lib/trading-week.ts';
import { createUnlockGuard, phaseWhenHidden } from '../lib/finance-lock-flow.ts';
import { cloudAccessGranted } from '../lib/trading-cloud-access.ts';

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

test('Finances: a passcode accepted after the page was hidden mid-check stays locked', () => {
  const guard = createUnlockGuard();
  guard.begin();
  assert.equal(guard.accepted(false), 'OPEN', 'visible throughout: opens');
  guard.begin();
  guard.hidden();
  assert.equal(guard.accepted(false), 'LOCKED', 'hidden during the check, visible again on reply: stays locked');
  guard.begin();
  assert.equal(guard.accepted(true), 'LOCKED', 'hidden when the reply arrives: stays locked');
  guard.begin();
  assert.equal(guard.accepted(false), 'OPEN', 'a new check starts clean');
  assert.equal(phaseWhenHidden('OPEN'), 'LOCKED');
  assert.equal(phaseWhenHidden('SET'), 'SET');
  assert.equal(phaseWhenHidden('UNAVAILABLE'), 'UNAVAILABLE');
});

test('trading calendar: access belongs to the user it was granted to, through sign-in, account switch and denial', () => {
  const grant = (userId, grantedTo, workspaceId, ready) => cloudAccessGranted({ userId, grantedTo, workspaceId, ready });
  assert.equal(grant(null, null, null, false), false, 'signed out');
  assert.equal(grant('a', null, null, false), false, 'signed in, access not yet checked');
  assert.equal(grant('a', 'a', 'ws-a', false), false, 'access granted, snapshot still loading');
  assert.equal(grant('a', 'a', 'ws-a', true), true, 'user A with verified access');
  // Direct switch from A to B: A's workspace and ready flag are still in memory for a moment.
  assert.equal(grant('b', 'a', 'ws-a', true), false, 'user B never sees user A\'s calendar during the switch');
  // B is denied workspace access: the grant is never moved to B.
  assert.equal(grant('b', null, null, false), false, 'user B without workspace access');
  assert.equal(grant('b', 'b', 'ws-b', true), true, 'user B after their own check');
});

test('the trading calendar and cloud sync use the per-user access rule', () => {
  const source = readFileSync(new URL('../app/trading-account-manager.tsx', import.meta.url), 'utf8');
  assert.match(source, /const calendarLocked = !cloudAccess;/);
  assert.doesNotMatch(source, /cloudReady && workspaceId|!cloudReady \|\| !workspaceId/, 'no gate bypasses the per-user rule');
  assert.match(source, /setCloudGrantedTo\(currentUserId\)/);
});
