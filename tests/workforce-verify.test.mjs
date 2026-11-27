import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseCheckEvidence, groupsToRecheck, compareClaims, recheckVerdict, needsRecheck, freshClaims, RECHECK_WINDOW_MS,
} from '../lib/workforce-verify.ts';

const claim = ['tool:run_infrastructure_check', 'check:runtime-cache=ok', 'check:durable-tables=6/6', 'finding:all good'];

test('only check: lines are treated as measured claims', () => {
  const claims = parseCheckEvidence(claim);
  assert.deepEqual([...claims], [['runtime-cache', 'ok'], ['durable-tables', '6/6']]);
  assert.deepEqual(groupsToRecheck(claims), ['infra']);
});

test('a claim the re-check reproduces is VERIFIED', () => {
  const fresh = freshClaims({ infra: ['check:runtime-cache=ok', 'check:durable-tables=6/6'] });
  const verdict = recheckVerdict(compareClaims(parseCheckEvidence(claim), fresh));
  assert.equal(verdict.state, 'VERIFIED');
  assert.match(verdict.rationale, /confirmed 2 measurement/);
});

test('a claim the re-check contradicts is DISPUTED, never VERIFIED', () => {
  const fresh = freshClaims({ infra: ['check:runtime-cache=ok', 'check:durable-tables=4/6'] });
  const verdict = recheckVerdict(compareClaims(parseCheckEvidence(claim), fresh));
  assert.equal(verdict.state, 'DISPUTED');
  assert.match(verdict.rationale, /durable-tables claimed 6\/6, re-check found 4\/6/);
});

test('an agent that only says it checked, with nothing re-runnable, stays OBSERVED', () => {
  const verdict = recheckVerdict(compareClaims(parseCheckEvidence(['check:made-up-check=fine']), new Map()));
  assert.equal(verdict.state, 'OBSERVED');
});

test('newer market data on re-check still confirms a last-bar claim', () => {
  const claims = parseCheckEvidence(['check:last-bar=2026-11-27T15:00:00Z']);
  const fresh = freshClaims({ integrations: ['check:last-bar=2026-11-27T15:01:00Z'] });
  assert.equal(recheckVerdict(compareClaims(claims, fresh)).state, 'VERIFIED');
  const older = freshClaims({ integrations: ['check:last-bar=2026-11-26T15:00:00Z'] });
  assert.equal(recheckVerdict(compareClaims(claims, older)).state, 'DISPUTED');
});

test('re-check targets only fresh, finished, not-yet-rechecked tasks', () => {
  const now = Date.parse('2026-11-27T18:00:00Z');
  const base = { status: 'DONE', updatedAt: '2026-11-27T17:59:00Z', evidence: claim };
  assert.equal(needsRecheck(base, now), true);
  assert.equal(needsRecheck({ ...base, status: 'RUNNING' }, now), false);
  assert.equal(needsRecheck({ ...base, evidence: ['tool:x'] }, now), false);
  assert.equal(needsRecheck({ ...base, updatedAt: new Date(now - RECHECK_WINDOW_MS - 1).toISOString() }, now), false);
  assert.equal(needsRecheck({ ...base, verification: { method: 'RECHECK', checkedAt: '2026-11-27T17:59:30Z' } }, now), false);
  // A label-only verdict does not count as having been re-checked.
  assert.equal(needsRecheck({ ...base, verification: { method: 'HEURISTIC', checkedAt: '2026-11-27T17:59:30Z' } }, now), true);
});
