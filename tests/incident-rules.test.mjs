import test from 'node:test';
import assert from 'node:assert/strict';
import { setupItems, supervisorIncidents } from '../lib/incident-rules.ts';

const checks = [
  { findings: ['Durable storage is not configured.', 'Runtime cache is unavailable.'], incidents: ['Runtime cache is unavailable.'] },
  { findings: ['No market bars received yet.'], incidents: [] },
];

test('missing setup is never an incident', () => {
  assert.deepEqual(supervisorIncidents([{ id: 'LEAD_GENERATOR', status: 'IDLE', lastResult: '' }], [checks[1]]), []);
  assert.deepEqual(setupItems([checks[1]]), ['No market bars received yet.']);
});

test('real breakage is an incident and says what broke', () => {
  const agents = [
    { id: 'TRADING_OBSERVER', status: 'ERROR', lastResult: 'Model call failed: credit balance is too low\nmore' },
    { id: 'SUPERVISOR', status: 'ERROR', lastResult: 'previous cycle' },
  ];
  assert.deepEqual(supervisorIncidents(agents, checks), [
    'TRADING OBSERVER failed: Model call failed: credit balance is too low',
    'Runtime cache is unavailable.',
  ]);
  assert.deepEqual(setupItems(checks), ['Durable storage is not configured.', 'No market bars received yet.']);
});

test('a task Dwight denied is not a governance violation', async () => {
  const { isGovernanceViolation } = await import('../lib/incident-rules.ts');
  assert.equal(isGovernanceViolation({ status: 'CANCELLED', governance: { action: 'WAIT_FOR_DWIGHT' } }), false);
  assert.equal(isGovernanceViolation({ status: 'WAITING_APPROVAL', governance: { action: 'WAIT_FOR_DWIGHT' } }), false);
  assert.equal(isGovernanceViolation({ status: 'QUEUED', governance: { action: 'USER_AUTHORIZED' } }), false);
  assert.equal(isGovernanceViolation({ status: 'DONE', governance: { action: 'WAIT_FOR_DWIGHT' } }), true);
  assert.equal(isGovernanceViolation({ status: 'RUNNING', governance: { action: 'BLOCKED' } }), true);
});
