// Who a podcast broadcast goes to. Pure, so the suppression rules are unit-tested
// (recipients.test.ts) without a database.
//
// THREE EXCLUSIONS, and each one is load bearing:
//   1. globallySuppressed: any waitlist_signups row for the address, on ANY funnel,
//      has unsubscribed_at set. That column carries Resend-level unsubscribes, hard
//      bounces and spam complaints (waitlist_apply_resend_event). The podcast row may
//      not carry the Resend contact id that event matched on, so checking only the
//      podcast row could mail an address that hard-bounced on another list.
//   2. podcastOptOuts: email_list_unsubscribes rows for the podcast lists ONLY: 'podcast' (old links, both shows)
//      or this show's own list (podcast_ttt / podcast_ccp, 2026-12-15; index.ts picks them with podcastOptOutLists).
//      Opting out of an Eden's Table list does not remove someone from the podcast
//      list: joining the podcast list afterwards is its own, newer consent.
//   3. alreadySent: founders_send_log rows for THIS campaign key, so "remaining"
//      stays honest across batches. The claim at send time is the real guard.

import { type PodcastShow, showsFromSource } from '../_shared/podcast-shows.ts';

export interface SignupRow {
  email: string | null;
  first_name: string | null;
  /** waitlist_signups.source: which show(s) the sign-up asked for (_shared/podcast-shows.ts showsFromSource). */
  source?: string | null;
}

export interface Recipient {
  email: string;
  first_name: string;
}

export function normalizeEmail(raw: string | null | undefined): string {
  return (raw ?? '').trim().toLowerCase();
}

export function selectPodcastRecipients(input: {
  podcastRows: SignupRow[];
  globallySuppressed: Set<string>;
  podcastOptOuts: Set<string>;
  alreadySent: Set<string>;
  /** Only sign-ups that asked for this show (2026-12-15). Omitted = the whole podcast list. */
  show?: PodcastShow;
  /**
   * Every later sign-up source per address (signup_events, podcast funnel). waitlist_signups is unique on
   * (email, entry_funnel) and keeps the FIRST source, so a family who joined for one show and later ticked the
   * other is only known to want both through these.
   */
  laterSources?: Map<string, string[]>;
}): Recipient[] {
  const seen = new Set<string>();
  const out: Recipient[] = [];
  for (const r of input.podcastRows) {
    // A show filter: a family on the list for the other show only never gets this one. An address with
    // two rows (one per show) is kept when ANY of its rows asked for this show.
    if (input.show) {
      const sources = [r.source, ...(input.laterSources?.get(normalizeEmail(r.email)) ?? [])];
      if (!sources.some((s) => showsFromSource(s).includes(input.show!))) continue;
    }
    const email = normalizeEmail(r.email);
    if (!email || !email.includes('@')) continue;
    if (seen.has(email)) continue;
    if (
      input.globallySuppressed.has(email) ||
      input.podcastOptOuts.has(email) ||
      input.alreadySent.has(email)
    ) continue;
    seen.add(email);
    // The broadcast builder falls back to "there" for a blank name; never "Hi ,".
    out.push({ email, first_name: (r.first_name ?? '').trim() });
  }
  return out;
}
