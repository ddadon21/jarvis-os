import test from 'node:test';
import assert from 'node:assert/strict';
import { activeWorkforceExecutions, trackWorkforceExecution } from '../lib/workforce-execution.ts';
import { executionIsFresh, floorState } from '../app/use-workforce.ts';

test('worker proof exists during an attempt and is cleared on success and failure', async () => {
  const task = { id: 'task-1', title: 'Verify release evidence', assignedTo: 'SUPERVISOR' };
  const pending = Promise.withResolvers();
  const first = trackWorkforceExecution(task, () => pending.promise);
  const [active] = activeWorkforceExecutions();
  assert.equal(active.taskId, task.id);
  assert.equal(active.agentId, task.assignedTo);
  assert.equal(active.title, task.title);
  assert.ok(active.heartbeatAt >= active.startedAt);
  await assert.rejects(trackWorkforceExecution(task, async () => { throw new Error('provider unavailable'); }), /provider unavailable/);
  assert.equal(activeWorkforceExecutions().length, 1, 'ending one attempt does not erase another');
  pending.resolve('checked');
  assert.equal(await first, 'checked');
  assert.deepEqual(activeWorkforceExecutions(), []);
});

test('workforce animation requires a fresh worker heartbeat and pause reports draining accurately', () => {
  const agent = { id: 'SUPERVISOR', status: 'RUNNING' };
  const tasks = [{ assignedTo: 'SUPERVISOR', status: 'RUNNING' }];
  assert.equal(floorState(agent, tasks), 'unconfirmed');
  assert.equal(floorState(agent, tasks, false, true), 'running');
  assert.equal(floorState(agent, tasks, true, true), 'draining');
  assert.equal(floorState(agent, tasks, true, false), 'paused');
  assert.equal(floorState({ ...agent, status: 'IDLE' }, [], false, false, true), 'unconfirmed');
  const proof = { heartbeatAt: 100_000 };
  assert.equal(executionIsFresh(proof, 105_000, 24_999), true);
  assert.equal(executionIsFresh(proof, 105_000, 25_000), false);
  assert.equal(executionIsFresh(proof, 99_999, 0), false);
});
