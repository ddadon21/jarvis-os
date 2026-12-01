import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { isDeepStrictEqual } from 'node:util';
import ts from 'typescript';
import * as session from '../lib/trading-session.ts';

function load(path, mocks, globals = {}) {
  const { outputText } = ts.transpileModule(readFileSync(new URL(path, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  runInNewContext(outputText, {
    ...globals, exports, require: (name) => { assert.ok(name in mocks, name); return mocks[name]; },
  });
  return exports;
}

function harness() {
  const rows = new Map();
  let failRead = false;
  let writes = 0;
  const db = {
    from(table) {
      assert.equal(table, 'trading_trade_events');
      return {
        async upsert(batch, options) {
          assert.equal(options.onConflict, 'client_event_id');
          assert.equal(options.ignoreDuplicates, true);
          writes++;
          for (const row of batch) if (!rows.has(row.client_event_id)) rows.set(row.client_event_id, row);
          return {};
        },
        select() {
          const filters = {};
          return {
            eq(column, value) { filters[column] = value; return this; },
            async in(_, ids) {
              if (failRead) { failRead = false; return { error: true }; }
              const data = [...rows.values()].filter((row) => ids.includes(row.client_event_id)
                && Object.entries(filters).every(([column, value]) => row[column] === value));
              return { data };
            },
          };
        },
      };
    },
  };
  const route = load('../app/api/trading/observer-events/route.ts', {
    'node:util': { isDeepStrictEqual },
    '../../../../lib/trading-device-link': { authenticateObserverDevice: async () => ({ deviceId: 'device' }) },
    '../../../../lib/jarvis-db': { durableContext: async () => ({ db, workspaceId: 'workspace' }) },
    '../../../../lib/trading-journal-sync': load('../lib/trading-journal-sync.ts', { './trading-session': session }),
  }, { Response, console, process: { env: { JARVIS_OBSERVER_JOURNAL_ACCEPT_FROM: '2026-12-02T00:00:00Z' } } });
  return {
    rows, writes: () => writes,
    interrupt: () => { failRead = true; },
    post(events, protocol = '2') {
      return route.POST(new Request('http://localhost/api/trading/observer-events', {
        method: 'POST', headers: { 'x-jarvis-journal-protocol': protocol }, body: JSON.stringify({ events }),
      }));
    },
  };
}

const entry = { id: 'event-1', tradeId: 'T1', type: 'ENTRY', at: '2026-12-02T15:00:00Z', quantity: 1 };

test('acknowledges only valid new raw evidence and blocks legacy or historical delivery', async () => {
  const h = harness();
  assert.equal((await h.post([entry], '1')).status, 409);
  assert.equal(h.writes(), 0);
  const response = await h.post([entry, { ...entry, id: 'old', at: '2026-11-30' }, { id: 'bad' }]);
  assert.deepEqual(await response.json(), { ok: true, journalProtocol: 2, accepted: ['event-1'], unacknowledged: 2 });
  assert.deepEqual(h.rows.get(entry.id).observer_raw, entry);
});

test('retry after an interrupted receipt confirms one immutable event', async () => {
  const h = harness();
  h.interrupt();
  assert.equal((await h.post([entry])).status, 502);
  assert.equal(h.rows.size, 1);
  assert.deepEqual((await (await h.post([entry])).json()).accepted, ['event-1']);
  assert.deepEqual((await (await h.post([{ ...entry, quantity: 2 }])).json()).accepted, []);
  assert.equal(h.rows.get(entry.id).quantity, 1);
});

test('conflicting copies of one event in a batch cannot be acknowledged', async () => {
  const h = harness();
  const response = await h.post([entry, { ...entry, quantity: 2 }]);
  assert.deepEqual((await response.json()).accepted, []);
  assert.equal(h.writes(), 0);
});
