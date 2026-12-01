import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const modulePath = process.env.JARVIS_TEST_PGLITE_MODULE;
if (!modulePath) throw new Error('Set JARVIS_TEST_PGLITE_MODULE to the isolated PGlite ESM entry point.');
const { PGlite } = await import(pathToFileURL(modulePath).href);
const workspace = '00000000-0000-0000-0000-000000000001';
const symbol = 'MNQ';
const openAt = '2026-12-02T00:00:00Z';
const exitAt = '2026-12-02T14:00:00Z';
const open = {
  symbol, side: 'LONG', quantity: 1, status: 'OPEN', entry_price: 100,
  stop_price: 95, target_price: 110, opened_at: openAt, session_day: '2026-12-02',
};
const closed = { ...open, status: 'CLOSED', exit_price: 106, closed_at: exitAt, realized_pnl: 12 };

const migrations = [
  '20261005000000_jarvis_durable_core.sql',
  '20261005010000_observer_journal.sql',
  '20261201023648_observer_journal_integrity.sql',
].map((file) => readFileSync(new URL('../supabase/migrations/' + file, import.meta.url), 'utf8').replace(/^\uFEFF/, ''));

test('isolated PostgreSQL Observer journal', async (t) => {
  const pg = new PGlite();
  t.after(() => pg.close());
  const rows = async (sql, args) => (await pg.query(sql, args)).rows;
  const count = async (table, condition = 'true') => Number((await rows('select count(*) from ' + table + ' where ' + condition))[0].count);
  const deliver = (id, type, at, contents = {}) => rows(
    `insert into public.trading_trade_events
     (workspace_id, client_event_id, trade_id, type, at, observer_device_id, observer_raw)
     values ($1, $2, 'T1', $3, $4, 'test-device', $5)
     on conflict (client_event_id) do nothing returning client_event_id`,
    [workspace, id, type, at, { id, type, at, ...contents }],
  );
  const review = async (id, at, disposition, evidence, projection) => (await rows(
    'select public.record_observer_review($1,$2,$3,$4,$5,$6,$7,$8) as result',
    [workspace, id, 'T1', at, disposition, evidence, 'Independently checked synthetic fixture', projection],
  ))[0].result;

  const [{ version }] = await rows('select version()');
  assert.match(version, /^PostgreSQL /);
  t.diagnostic(version);
  await pg.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create schema jarvis_private;
    create table public.jarvis_workspaces (id uuid primary key);
    insert into public.jarvis_workspaces values ('${workspace}');
    grant select on public.jarvis_workspaces to service_role;
    create function jarvis_private.is_workspace_member(uuid) returns boolean language sql as 'select false';
  `);
  for (const sql of migrations.slice(0, 2)) await pg.exec(sql);
  await t.test('partial index fails; full index infers with distinct legacy NULLs', async () => {
    const statement = `insert into public.trading_trade_events (workspace_id,client_event_id,type,at)
      values ($1,$2,'PREPARING',$3) on conflict (client_event_id) do nothing returning id`;
    await assert.rejects(rows(statement, [workspace, null, openAt]), { code: '42P10' });
    await pg.exec(migrations[2]);
    assert.equal((await rows(statement, [workspace, null, openAt])).length, 1);
    assert.equal((await rows(statement, [workspace, null, openAt])).length, 1);
    assert.equal(await count('public.trading_trade_events', 'client_event_id is null'), 2);
    const [privilege] = await rows(`select
      has_function_privilege('anon', 'public.record_observer_review(uuid,text,text,timestamptz,text,text[],text,jsonb)', 'EXECUTE') as anon,
      has_function_privilege('authenticated', 'public.record_observer_review(uuid,text,text,timestamptz,text,text[],text,jsonb)', 'EXECUTE') as authenticated`);
    assert.deepEqual(privilege, { anon: false, authenticated: false });
    await pg.exec('set role service_role');
  });
  await t.test('duplicate raw delivery preserves first evidence and never projects', async () => {
    assert.equal((await deliver('exit', 'EXIT', exitAt)).length, 1);
    assert.equal((await deliver('entry', 'ENTRY', openAt, { quantity: 1 })).length, 1);
    assert.equal((await deliver('entry', 'ENTRY', openAt, { quantity: 299.05 })).length, 0);
    const [evidence] = await rows("select observer_raw from public.trading_trade_events where client_event_id = 'entry'");
    assert.equal(evidence.observer_raw.quantity, 1);
    assert.equal(await count('public.trading_trades'), 0);
    assert.equal(await review('disputed', exitAt, 'DISPUTED', ['exit'], null), 'DISPUTED');
    assert.equal(await count('public.trading_trades'), 0);
  });
  await t.test('interrupted review rolls back then retry projects and links the same trade once', async () => {
    const frame = "insert into public.trading_trade_frames (workspace_id,trade_id,captured_at,object_path) values ($1,'T1',$2,'fixture.jpg') on conflict (workspace_id,trade_id,captured_at) do nothing";
    await rows(frame, [workspace, openAt]);
    await rows(frame, [workspace, openAt]);
    assert.equal(await count('public.trading_trade_frames'), 1);
    await pg.exec('begin');
    assert.equal(await review('close', exitAt, 'VALIDATED', ['entry', 'exit'], closed), 'PROJECTED');
    await pg.exec('rollback');
    assert.equal(await count('public.trading_trades'), 0);
    assert.equal(await count('public.jarvis_runtime_events'), 0);
    assert.equal(await review('close', exitAt, 'VALIDATED', ['entry', 'exit'], closed), 'PROJECTED');
    assert.equal(await review('close', exitAt, 'VALIDATED', ['entry', 'exit'], closed), 'DUPLICATE');
    assert.equal((await rows(`select f.object_path from public.trading_trade_frames f join public.trading_trades t
      on (f.workspace_id, f.trade_id) = (t.workspace_id, t.id)`)).length, 1);
    assert.equal(await count('public.jarvis_runtime_events'), 1);
  });
  await t.test('late older review and repeated close cannot regress a trade', async () => {
    assert.equal(await review('older', openAt, 'VALIDATED', ['entry'], open), 'SUPERSEDED');
    await assert.rejects(
      review('new-open', '2026-12-02T16:00:00Z', 'VALIDATED', ['entry'], open), /cannot be reopened/,
    );
    await assert.rejects(
      review('bad-size', '2026-12-02T16:00:00Z', 'VALIDATED', ['entry'], { ...closed, quantity: 299.05 }),
      /Invalid validated trade snapshot/,
    );
    assert.equal(await review('correction', '2026-12-02T17:00:00Z', 'TRADER_CORRECTION', ['entry','exit'],
      { ...closed, realized_pnl: 11 }), 'PROJECTED');
    assert.equal(await count('public.jarvis_runtime_events'), 1);
    assert.equal(await count('public.trading_observer_reviews', "review_id in ('new-open','bad-size')"), 0);
    const [trade] = await rows('select status, quantity, realized_pnl from public.trading_trades');
    assert.equal(trade.status, 'CLOSED');
    assert.equal(Number(trade.quantity), 1);
    assert.equal(Number(trade.realized_pnl), 11);
  });
});
