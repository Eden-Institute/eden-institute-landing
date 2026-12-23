// deno test supabase/functions/_shared/list-send-plan.test.ts

import { assert, assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import {
  batchKey, batchOutcome, broadcastClash, checkSendAt, fillName, isListAudience, isListTopic, leftoverProblem, listSendCheck, sendTags, useOwnUnsubscribe,
} from './list-send-plan.ts';

Deno.test('first name: used when we have it, the fallback when we do not', () => {
  assertEquals(fillName('Hi {{{contact.first_name|there}}},', 'Ana', true), 'Hi Ana,');
  for (const none of [null, '', '   ']) assertEquals(fillName('Hi {{{contact.first_name|there}}},', none, true), 'Hi there,');
  assertEquals(fillName('{{{ contact.first_name | friend }}}', null, true), 'friend');
  assertEquals(fillName('Hi {{{contact.first_name}}}', null, true), 'Hi ');
});

Deno.test('first name: cannot add code to an email, or break a subject line', () => {
  assertEquals(fillName('{{{contact.first_name|x}}}', '<b>"A" & B</b>', true), '&lt;b&gt;&quot;A&quot; &amp; B&lt;/b&gt;');
  assertEquals(fillName('{{{contact.first_name|x}}}', 'A\r\nBcc: z', false), 'A Bcc: z');
  assertEquals(fillName('{{{contact.first_name|x}}}', "$& $1 O'Neil", false), "$& $1 O'Neil");
});

Deno.test('unsubscribe: every Resend placeholder becomes ours', () => {
  const out = useOwnUnsubscribe('<a href="{{{RESEND_UNSUBSCRIBE_URL}}}">a</a><a href="{{{RESEND_UNSUBSCRIBE_URL}}}">b</a>');
  assertEquals(out, '<a href="{{UNSUB_URL}}">a</a><a href="{{UNSUB_URL}}">b</a>');
});

Deno.test('a leftover placeholder is caught in either place', () => {
  assertEquals(leftoverProblem('Hi', '<style>a{color:red}</style><p>ok</p>'), null);
  assert(leftoverProblem('Hi {{{contact.last_name}}}', 'ok')?.startsWith('subject'));
  assert(leftoverProblem('Hi', '<p>{{UNSUB_URL}}</p>')?.startsWith('html'));
});

Deno.test('batch key: the same until Resend certainly refused it, and never shared by two batches', () => {
  assertEquals(batchKey('a', 1, 0), batchKey('a', 1, 0));
  assertEquals(new Set([batchKey('a', 1, 0), batchKey('a', 2, 0), batchKey('a', 1, 1), batchKey('b', 1, 0)]).size, 4);
});

Deno.test('a name holding braces cannot stop an email for everyone', () => {
  for (const n of ['{{x', '{{UNSUB_URL}}', '{{{contact.first_name}}}']) {
    assertEquals(leftoverProblem('s', fillName('Hi {{{contact.first_name|there}}}', n, true)), null);
  }
});

Deno.test('Advent is refused: this sender does not check its opt-in or topic', () => {
  assert(isListAudience('everyone') && isListAudience('weekly'));
  assert(!isListAudience('advent_2026') && !isListAudience('all'));
});

Deno.test('a Broadcast still in Resend blocks the same name, or anything within a day', () => {
  const at = Date.parse('2027-01-02T01:00:00Z');
  const b = (name: string, status: string, scheduled_at: string | null) => [{ name, status, scheduled_at }];
  assert(broadcastClash(b('Jan 1', 'scheduled', '2027-01-02 01:00:00+00'), 'Jan 1 2027', at));
  assert(broadcastClash(b('Same', 'scheduled', '2027-03-01 01:00:00+00'), 'Same', at));
  assert(broadcastClash(b('Same', 'sent', '2026-01-01 01:00:00+00'), 'Same', at));
  assert(broadcastClash(b('No time', 'queued', null), 'x', at));
  assertEquals(broadcastClash(b('Jan 3', 'scheduled', '2027-01-04 01:30:00+00'), 'Jan 1', at), null);
  assertEquals(broadcastClash([...b('x', 'draft', null), ...b('PROOF Jan 1', 'sent', null)], 'Jan 1', at), null);
});

Deno.test('the morning digest speaks up when an email is late, stuck, held or partly unknown', () => {
  const now = Date.parse('2027-01-02T14:00:00Z');
  const row = (status: string, scheduled_at: string | null, unknown = 0) =>
    [{ name: 'Jan 1', status, scheduled_at, held_reason: null, list_send_batches: Array(unknown).fill({ status: 'unknown' }) }];
  assertEquals(listSendCheck(null, now).ok, null);
  assertEquals(listSendCheck([], now).ok, true);
  assertEquals(listSendCheck(row('scheduled', '2027-01-09T01:00:00Z'), now).ok, true);
  assertEquals(listSendCheck(row('sending', '2027-01-02T13:30:00Z'), now).ok, true);
  assertEquals(listSendCheck(row('sent', '2027-01-02T01:00:00Z'), now).ok, true);
  for (const r of [row('scheduled', '2027-01-02T01:00:00Z'), row('scheduled', null), row('sending', '2027-01-02T01:00:00Z'), row('held', '2027-01-09T01:00:00Z'), row('sent', '2027-01-02T01:00:00Z', 1)]) {
    assertEquals(listSendCheck(r, now).ok, false);
  }
});

Deno.test('tags use only characters Resend accepts', () => {
  for (const t of sendTags('Jan 1: New Semester!', '2027-01-01 new semester')) assert(/^[A-Za-z0-9_-]{1,256}$/.test(t.value), t.value);
});

Deno.test("what Resend's answer means", () => {
  assertEquals(batchOutcome(200, ''), 'sent');
  assertEquals(batchOutcome(429, 'rate_limit_exceeded'), 'refused');
  assertEquals(batchOutcome(429, 'daily_quota_exceeded'), 'hold');
  assertEquals(batchOutcome(429, 'monthly_quota_exceeded'), 'hold');
  for (const s of [0, 408, 500, 503]) assertEquals(batchOutcome(s, ''), 'retry');
  assertEquals(batchOutcome(409, 'concurrent_idempotent_requests'), 'retry');
  assertEquals(batchOutcome(409, 'invalid_idempotent_request'), 'hold');
  for (const s of [400, 401, 403, 422]) assertEquals(batchOutcome(s, 'validation_error'), 'hold');
});

Deno.test('send time: a zone is required, and 15 minutes to 60 days ahead', () => {
  const now = Date.parse('2026-12-24T12:00:00Z');
  assertEquals(checkSendAt('2027-01-01T19:00:00-06:00', now), { iso: '2027-01-02T01:00:00.000Z' });
  for (const bad of ['2027-01-01T19:00:00', '2027-01-01', 'in 1 hour', null, '2026-12-24T12:05:00Z', '2027-06-01T00:00:00Z']) {
    assert('error' in checkSendAt(bad, now), String(bad));
  }
});

Deno.test('only real topics', () => {
  assert(isListTopic('fridays'));
  assert(!isListTopic('toString'));
  assert(!isListTopic(undefined));
});
