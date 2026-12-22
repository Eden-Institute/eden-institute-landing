import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { welcomeTags, welcomeTagValue } from './welcome-tags.ts';

Deno.test('welcomeTags: the free-week welcome is tagged with its magnet key as campaign + email_key', () => {
  assertEquals(welcomeTags('seedlings_magnet'), [
    { name: 'campaign', value: 'seedlings_magnet' },
    { name: 'email_key', value: 'seedlings_magnet' },
  ]);
  assertEquals(welcomeTags('sprouts_magnet')[1], { name: 'email_key', value: 'sprouts_magnet' });
});

Deno.test('welcomeTags: every welcome key resend-waitlist sets passes Resend tag rules unchanged', () => {
  for (const k of ['homeschool', 'sprouts_magnet', 'seedlings_magnet', 'advent_2026', 'back_to_eden_ch1', 'unschooled_intro', 'cultivators_waitlist', 'practitioners_waitlist', 'podcast', 'podcast_ccp']) {
    assertEquals(welcomeTagValue(k), k);
    assertEquals(welcomeTags(k).length, 2);
  }
});

Deno.test('welcomeTags: characters Resend rejects become underscores; empty key sends no tags', () => {
  assertEquals(welcomeTagValue('sprouts magnet.v2'), 'sprouts_magnet_v2');
  assertEquals(welcomeTags(''), []);
  assertEquals(welcomeTags('   '), []);
  assertEquals(welcomeTags(null), []);
  assertEquals(welcomeTags(undefined), []);
  assertEquals(welcomeTagValue('x'.repeat(300)).length, 256);
});
