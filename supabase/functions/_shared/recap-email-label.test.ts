import { assertEquals } from 'jsr:@std/assert@1';
import { broadcastIdsToName, recapEmailLabel, UNTAGGED_LABEL } from './recap-email-label.ts';

const names = new Map([['11f863c5-290d-4dc7-9fbc-af48e35b359a', 'Dec 18 list: lemon balm (Sprouts Week 3)']]);

Deno.test('a tagged email keeps its email_key, even if a broadcast id is present', () => {
  assertEquals(recapEmailLabel({ email_key: 'magnet_lesson_2_sprouts', broadcast_id: 'x' }, names), 'magnet_lesson_2_sprouts');
});

Deno.test('a Broadcast event is named by its Broadcast', () => {
  assertEquals(
    recapEmailLabel({ email_key: null, broadcast_id: '11f863c5-290d-4dc7-9fbc-af48e35b359a' }, names),
    'List email: Dec 18 list: lemon balm (Sprouts Week 3)',
  );
});

Deno.test('a Broadcast whose name could not be read shows its short id', () => {
  assertEquals(recapEmailLabel({ email_key: null, broadcast_id: '0a091670-4e7c-4a4f-9596-0ecd557217ab' }, names), 'List email: 0a091670');
});

Deno.test('no key and no broadcast id stays untagged', () => {
  assertEquals(recapEmailLabel({ email_key: null, broadcast_id: null }, names), UNTAGGED_LABEL);
  assertEquals(recapEmailLabel({ email_key: null }, names), UNTAGGED_LABEL);
  assertEquals(recapEmailLabel({ email_key: null, broadcast_id: '  ' }, names), UNTAGGED_LABEL);
});

Deno.test('ids to name: distinct, only untagged events, capped', () => {
  const ev = [
    { email_key: null, broadcast_id: 'a' }, { email_key: null, broadcast_id: 'a' },
    { email_key: 'k', broadcast_id: 'b' }, { email_key: null, broadcast_id: 'c' }, { email_key: null, broadcast_id: null },
  ];
  assertEquals(broadcastIdsToName(ev), ['a', 'c']);
  assertEquals(broadcastIdsToName(ev, 1), ['a']);
});
