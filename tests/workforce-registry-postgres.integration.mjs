import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const modulePath = process.env.JARVIS_TEST_PGLITE_MODULE;
if (!modulePath) throw new Error('Set JARVIS_TEST_PGLITE_MODULE to the isolated PGlite ESM entry point.');
const { PGlite } = await import(pathToFileURL(modulePath).href);
const workspace = '00000000-0000-0000-0000-000000000101';
const otherWorkspace = '00000000-0000-0000-0000-000000000102';
const migration = readFileSync(new URL('../supabase/migrations/20261205011807_hjv_workforce_registry.sql', import.meta.url), 'utf8');

test('isolated PostgreSQL workforce registry and task leases', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'hjv-workforce-'));
  let db = new PGlite(directory);
  t.after(async () => { await db.close(); await rm(directory, { recursive: true, force: true }); });
  const rows = async (query, parameters) => (await db.query(query, parameters)).rows;
  const claim = (employee = 'SUPERVISOR', worker = 'worker-a', scope = workspace) =>
    rows('select * from public.claim_hjv_task($1,$2,$3,60)', [scope, employee, worker]);
  const submit = async (task, token, proof) => (await rows(
    'select public.submit_hjv_task_outcome($1,$2,$3,$4) as accepted', [workspace, task, token, proof],
  ))[0].accepted;
  const store = (id, { scope = workspace, employee = 'SUPERVISOR', approved = true, permission = 'READ', attempts = 1, key = id } = {}) => rows(`
    insert into public.hjv_tasks (workspace_id,id,employee_id,title,expected_deliverable,acceptance_criteria,
      idempotency_key,permission_required,approval_required,status,max_attempts)
    values($1,$2,$3,'Check evidence','Evidence report','Trace instructions and outcomes',$4,$5,not $6,'QUEUED',$7)
    returning id`, [scope, id, employee, key, permission, approved, attempts]);
  const expire = (task) => rows('update public.hjv_tasks set lease_expires_at = now() - interval \'1 second\' where workspace_id=$1 and id=$2', [workspace, task]);

  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create table public.jarvis_workspaces (id uuid primary key, slug text not null unique);
    insert into public.jarvis_workspaces values ('${workspace}', 'primary'), ('${otherWorkspace}', 'other');
    alter default privileges grant all on tables to service_role;
  `);
  await db.exec(migration);

  await t.test('seeds only the existing primary roster with the legacy IDs and limits', async () => {
    assert.deepEqual(await rows('select id,permission_ceiling from public.hjv_employees where workspace_id=$1 order by id', [workspace]), [
      { id: 'DEAL_FINDER', permission_ceiling: 'ANALYZE' },
      { id: 'SUPERVISOR', permission_ceiling: 'WRITE_INTERNAL' },
      { id: 'TRADING_OBSERVER', permission_ceiling: 'WRITE_INTERNAL' },
    ]);
    assert.deepEqual(await rows('select id from public.hjv_employees where workspace_id=$1', [otherWorkspace]), []);
    const [grants] = await rows(`select
      has_table_privilege('anon','public.hjv_tasks','SELECT') as anon_read,
      has_table_privilege('authenticated','public.hjv_employees','INSERT') as browser_write,
      has_table_privilege('service_role','public.hjv_tasks','DELETE') as service_delete,
      has_function_privilege('authenticated','public.claim_hjv_task(uuid,text,text,integer)','EXECUTE') as browser_claim`);
    assert.deepEqual(grants, { anon_read: false, browser_write: false, service_delete: false, browser_claim: false });
  });

  await t.test('writes stay workspace-scoped and duplicate intake is rejected by the database', async () => {
    await db.exec('set role service_role');
    await assert.rejects(store('cross-workspace', { scope: otherWorkspace }), { code: '23503' });
    await store('report-task', { attempts: 2, key: 'report-key' });
    await assert.rejects(store('duplicate-task', { key: 'report-key' }), { code: '23505' });
    await store('approval-task', { approved: false });
    await store('external-task', { permission: 'EXTERNAL_LOW_RISK' });
    await store('exceeds-ceiling', { employee: 'DEAL_FINDER', permission: 'WRITE_INTERNAL' });
    assert.deepEqual(await claim('DEAL_FINDER'), []);
    assert.deepEqual(await claim('SUPERVISOR', 'worker-b', otherWorkspace), []);
  });

  await t.test('restart preserves the active attempt and fencing prevents an old worker write', async () => {
    const [first] = await claim();
    assert.equal(first.id, 'report-task');
    assert.equal(first.attempt_count, 1);
    assert.deepEqual(await claim('SUPERVISOR', 'worker-b'), []);
    await db.close();
    db = new PGlite(directory);
    await db.exec('set role service_role');
    assert.deepEqual(await claim('SUPERVISOR', 'worker-b'), []);
    const renew = (token) => rows('select public.renew_hjv_task_lease($1,$2,$3,90) as expires', [workspace, first.id, token]);
    assert.ok((await renew(first.lease_token))[0].expires);
    await expire(first.id);
    assert.equal(await submit(first.id, first.lease_token, { report: 'old output' }), false);
    const [replacement] = await claim('SUPERVISOR', 'worker-b');
    assert.equal(replacement.id, first.id);
    assert.equal(replacement.attempt_count, 2);
    assert.notEqual(replacement.lease_token, first.lease_token);
    assert.equal((await renew(first.lease_token))[0].expires, null);
    assert.equal(await submit(first.id, replacement.lease_token, {}), false);
    assert.equal(await submit(first.id, replacement.lease_token, { report: 'reviewable output' }), true);
    assert.equal(await submit(first.id, replacement.lease_token, { report: 'duplicate output' }), false);
    assert.deepEqual(await rows('select status,lease_token,outcome from public.hjv_tasks where workspace_id=$1 and id=$2', [workspace, first.id]), [
      { status: 'REVIEWING', lease_token: null, outcome: { report: 'reviewable output' } },
    ]);
  });

  await t.test('an exhausted attempt fails and a paused employee gets no new work', async () => {
    await store('last-attempt');
    const [attempt] = await claim();
    assert.equal(attempt.id, 'last-attempt');
    await expire(attempt.id);
    assert.deepEqual(await claim(), []);
    const [failure] = await rows('select status,worker_id,last_error from public.hjv_tasks where workspace_id=$1 and id=$2', [workspace, attempt.id]);
    assert.equal(failure.status, 'FAILED');
    assert.equal(failure.worker_id, null);
    assert.match(failure.last_error, /attempts are exhausted/);
    await store('waiting-for-resume');
    await rows("update public.hjv_employees set status='PAUSED' where workspace_id=$1 and id='SUPERVISOR'", [workspace]);
    assert.deepEqual(await claim(), []);
    await rows("update public.hjv_employees set status='REGISTERED' where workspace_id=$1 and id='SUPERVISOR'", [workspace]);
    const [resumed] = await claim();
    assert.equal(resumed.id, 'waiting-for-resume');
  });

  await t.test('retryable failure waits and the superseded attempt cannot alter it', async () => {
    await store('retry-task', { attempts: 2 });
    const [first] = await claim();
    assert.equal(first.id, 'retry-task');
    const fail = async (token, delay) => (await rows(
      'select public.fail_hjv_task_attempt($1,$2,$3,$4,$5) as accepted',
      [workspace, first.id, token, 'Provider unavailable', delay],
    ))[0].accepted;
    assert.equal(await fail(first.lease_token, 0), false);
    assert.equal(await fail(first.lease_token, 60), true);
    assert.equal(await fail(first.lease_token, 60), false);
    assert.deepEqual(await claim(), []);
    await rows('update public.hjv_tasks set next_attempt_at=now() where workspace_id=$1 and id=$2', [workspace, first.id]);
    const [second] = await claim();
    assert.equal(second.attempt_count, 2);
    assert.equal(await fail(second.lease_token, 60), true);
    assert.deepEqual(await rows('select status,attempt_count,last_error from public.hjv_tasks where workspace_id=$1 and id=$2', [workspace, first.id]), [
      { status: 'FAILED', attempt_count: 2, last_error: 'Provider unavailable' },
    ]);
  });
});
