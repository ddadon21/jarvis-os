import test from 'node:test';
import assert from 'node:assert/strict';
import { dueForAlert, joinLink, platform } from '../lib/meeting-rules.ts';

const now = new Date('2026-11-29T15:00:00Z');
const at = (min) => new Date(now.getTime() + min * 60_000).toISOString();

test('alerts only for events starting within 10 minutes', () => {
  const events = [
    { id: 'a', title: 'Soon', start: at(8) },
    { id: 'b', title: 'Later', start: at(25) },
    { id: 'c', title: 'All day', start: null },
    { id: 'd', title: 'Cancelled', start: at(5), status: 'cancelled' },
    { id: 'e', title: 'Just started', start: at(-1) },
    { id: 'f', title: 'Long started', start: at(-10) },
  ];
  assert.deepEqual(dueForAlert(events, now).map((e) => e.id), ['a', 'e']);
});

test('finds the meeting link in the invite', () => {
  assert.equal(joinLink({ location: 'https://us02web.zoom.us/j/123?pwd=x', description: null }), 'https://us02web.zoom.us/j/123?pwd=x');
  assert.equal(joinLink({ description: 'Join our voice chat: https://discord.gg/abcd. See you!', hangoutLink: null }), 'https://discord.gg/abcd');
  assert.equal(joinLink({ hangoutLink: 'https://meet.google.com/xyz', description: 'agenda https://docs.google.com/x' }), 'https://meet.google.com/xyz');
  assert.equal(platform('https://discord.com/events/1/2'), 'Discord');
  assert.equal(joinLink({}), null);
});
