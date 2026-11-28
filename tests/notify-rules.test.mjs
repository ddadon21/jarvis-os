import test from 'node:test';
import assert from 'node:assert/strict';
import { routeFor, inQuietHours, xmlEscape } from '../lib/notify-rules.ts';

test('default routes: trade closes push and call, leads push', () => {
  assert.deepEqual(routeFor('trade.closed'), ['push', 'call']);
  assert.deepEqual(routeFor('leads.ready'), ['push']);
});

test('routes can be overridden per event', () => {
  process.env.JARVIS_NOTIFY_LEADS_READY = 'push, sms ,bogus';
  try { assert.deepEqual(routeFor('leads.ready'), ['push', 'sms']); }
  finally { delete process.env.JARVIS_NOTIFY_LEADS_READY; }
});

test('quiet hours wrap past midnight in New York time', () => {
  const at = (iso) => new Date(iso);
  assert.equal(inQuietHours(at('2026-11-28T04:00:00Z'), '22-7', 'America/New_York'), true);  // 11 PM ET
  assert.equal(inQuietHours(at('2026-11-28T11:30:00Z'), '22-7', 'America/New_York'), true);  // 6:30 AM ET
  assert.equal(inQuietHours(at('2026-11-28T15:00:00Z'), '22-7', 'America/New_York'), false); // 10 AM ET
  assert.equal(inQuietHours(at('2026-11-28T15:00:00Z'), 'off', 'America/New_York'), false);
});

test('spoken text is safe inside the call script', () => {
  assert.equal(xmlEscape('Win <+$500> & done'), 'Win &lt;+$500&gt; &amp; done');
});

test('quiet hours midnight to 6 AM', () => {
  const at = (iso) => new Date(iso);
  assert.equal(inQuietHours(at('2026-11-28T06:00:00Z'), '0-6', 'America/New_York'), true);   // 1 AM ET
  assert.equal(inQuietHours(at('2026-11-28T11:30:00Z'), '0-6', 'America/New_York'), false);  // 6:30 AM ET
  assert.equal(inQuietHours(at('2026-11-28T04:30:00Z'), '0-6', 'America/New_York'), false);  // 11:30 PM ET
});

test('only trades, leads, meetings, Annie and real breakage notify by default', () => {
  assert.deepEqual(routeFor('approval.needed'), []);
  assert.deepEqual(routeFor('agent.failed'), []);
  assert.deepEqual(routeFor('system.incident'), ['push']);
  assert.deepEqual(routeFor('meeting.soon'), ['push']);
  assert.deepEqual(routeFor('leads.ready'), ['push']);
  process.env.JARVIS_NOTIFY_TRADE_CLOSED = 'off';
  try { assert.deepEqual(routeFor('trade.closed'), []); }
  finally { delete process.env.JARVIS_NOTIFY_TRADE_CLOSED; }
});
