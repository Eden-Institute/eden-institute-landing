// Run with: deno test supabase/functions/podcast-announce/recipients.test.ts

import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { selectPodcastRecipients } from './recipients.ts';

const none = () => new Set<string>();

Deno.test('keeps a normal subscriber, normalizing the address', () => {
  const out = selectPodcastRecipients({
    podcastRows: [{ email: '  Mom@Example.com ', first_name: ' Ruth ' }],
    globallySuppressed: none(),
    podcastOptOuts: none(),
    alreadySent: none(),
  });
  assertEquals(out, [{ email: 'mom@example.com', first_name: 'Ruth' }]);
});

Deno.test('a hard bounce or complaint on ANY list blocks the address', () => {
  const out = selectPodcastRecipients({
    podcastRows: [{ email: 'bounced@example.com', first_name: 'A' }],
    globallySuppressed: new Set(['bounced@example.com']),
    podcastOptOuts: none(),
    alreadySent: none(),
  });
  assertEquals(out.length, 0);
});

Deno.test('a podcast opt-out blocks the address', () => {
  const out = selectPodcastRecipients({
    podcastRows: [{ email: 'left@example.com', first_name: 'B' }],
    globallySuppressed: none(),
    podcastOptOuts: new Set(['left@example.com']),
    alreadySent: none(),
  });
  assertEquals(out.length, 0);
});

Deno.test('already sent for this campaign is skipped', () => {
  const out = selectPodcastRecipients({
    podcastRows: [{ email: 'done@example.com', first_name: 'C' }],
    globallySuppressed: none(),
    podcastOptOuts: none(),
    alreadySent: new Set(['done@example.com']),
  });
  assertEquals(out.length, 0);
});

Deno.test('duplicates collapse to one send, and malformed or blank rows are dropped', () => {
  const out = selectPodcastRecipients({
    podcastRows: [
      { email: 'twice@example.com', first_name: 'D' },
      { email: 'TWICE@example.com', first_name: 'D again' },
      { email: 'no-at-sign', first_name: 'E' },
      { email: null, first_name: 'F' },
      { email: '   ', first_name: 'G' },
    ],
    globallySuppressed: none(),
    podcastOptOuts: none(),
    alreadySent: none(),
  });
  assertEquals(out, [{ email: 'twice@example.com', first_name: 'D' }]);
});

Deno.test('a blank first name is kept blank (the builder says "there")', () => {
  const out = selectPodcastRecipients({
    podcastRows: [{ email: 'anon@example.com', first_name: null }],
    globallySuppressed: none(),
    podcastOptOuts: none(),
    alreadySent: none(),
  });
  assertEquals(out, [{ email: 'anon@example.com', first_name: '' }]);
});

Deno.test('a show filter keeps only sign-ups that asked for that show; both counts for each', () => {
  const rows = [
    { email: 'ttt-old@example.com', first_name: 'A', source: 'ttt_eden_page' },
    { email: 'ccp@example.com', first_name: 'B', source: 'podcasts_page_ccp' },
    { email: 'both@example.com', first_name: 'C', source: 'podcasts_page_both' },
    { email: 'ttt-new@example.com', first_name: 'D', source: 'podcasts_page_ttt' },
    { email: 'two-rows@example.com', first_name: 'E', source: 'ttt_site' },
    { email: 'two-rows@example.com', first_name: 'E', source: 'podcasts_page_ccp' },
  ];
  const base = { podcastRows: rows, globallySuppressed: none(), podcastOptOuts: none(), alreadySent: none() };
  assertEquals(selectPodcastRecipients({ ...base, show: 'ttt' }).map((r) => r.email),
    ['ttt-old@example.com', 'both@example.com', 'ttt-new@example.com', 'two-rows@example.com']);
  assertEquals(selectPodcastRecipients({ ...base, show: 'ccp' }).map((r) => r.email),
    ['ccp@example.com', 'both@example.com', 'two-rows@example.com']);
  assertEquals(selectPodcastRecipients(base).length, 5);
});

Deno.test('the show filter never overrides an opt-out', () => {
  const out = selectPodcastRecipients({
    podcastRows: [{ email: 'left@example.com', first_name: 'F', source: 'podcasts_page_ccp' }],
    globallySuppressed: none(),
    podcastOptOuts: new Set(['left@example.com']),
    alreadySent: none(),
    show: 'ccp',
  });
  assertEquals(out.length, 0);
});

Deno.test('a family who joined for TTT and later ticked CCP gets CCP too (later sign-up sources), keeping her name', () => {
  const out = selectPodcastRecipients({
    podcastRows: [{ email: 'Later@example.com', first_name: 'Hannah', source: 'ttt_site' }],
    globallySuppressed: none(),
    podcastOptOuts: none(),
    alreadySent: none(),
    show: 'ccp',
    laterSources: new Map([['later@example.com', ['podcasts_page_ccp']]]),
  });
  assertEquals(out, [{ email: 'later@example.com', first_name: 'Hannah' }]);
  const none2 = selectPodcastRecipients({
    podcastRows: [{ email: 'only-ttt@example.com', first_name: 'I', source: 'ttt_site' }],
    globallySuppressed: none(),
    podcastOptOuts: none(),
    alreadySent: none(),
    show: 'ccp',
    laterSources: new Map([['only-ttt@example.com', ['ttt_site']]]),
  });
  assertEquals(none2.length, 0);
});
