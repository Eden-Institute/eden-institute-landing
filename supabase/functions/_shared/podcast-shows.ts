// supabase/functions/_shared/podcast-shows.ts
//
// Camila's two sister podcasts on one sign-up (2026-12-10, her taps in Lane 2: "/podcasts", "One form, tick one
// or both", "I draft one [CCP welcome], you test it first"). PURE: resend-waitlist uses it, the tests pin it.
//
// The sign-up stays on the 'podcast' funnel (its own list and unsubscribe, no Eden's Table sequences). What is new is
// WHICH show(s): a Resend segment per show, kept apart so each show's list can be mailed on its own. Segments are
// static (Resend has no filter builder) and contact-properties-sync never removes anyone from a segment outside its
// SEGMENT_RULES, so membership written here stays.

export const PODCAST_SHOW_KEYS = ['ccp', 'ttt'] as const;
export type PodcastShow = typeof PODCAST_SHOW_KEYS[number];

export const PODCAST_SHOWS: Record<PodcastShow, { name: string; segment: string }> = {
  ccp: { name: 'Crunchy Christian Podcast', segment: 'Podcast: Crunchy Christian Podcast' },
  ttt: { name: 'Tales & Table Talk', segment: 'Podcast: Tales & Table Talk' },
};

/** The /podcasts form's source; the server turns it into podcasts_page_ccp / _ttt / _both. */
export const PODCASTS_PAGE_SOURCE = 'podcasts_page';

/**
 * The shows a podcast sign-up asked for: any of 'ccp' / 'ttt', each once. A sign-up that names none (the older
 * Tales & Table Talk forms, which never sent the field) is Tales & Table Talk, as it always was.
 */
export function cleanPodcastShows(raw: unknown): PodcastShow[] {
  const list = Array.isArray(raw) ? raw : typeof raw === 'string' ? [raw] : [];
  const out = PODCAST_SHOW_KEYS.filter((k) => list.includes(k));
  return out.length ? out : ['ttt'];
}

/**
 * The source stored in Postgres (the source of truth Resend is rebuilt from), so the show choice is never only in
 * Resend: the /podcasts form's 'podcasts_page' becomes podcasts_page_ccp, podcasts_page_ttt or podcasts_page_both.
 * Any other source is left exactly as sent.
 */
export function podcastSource<T extends string | null | undefined>(source: T, shows: PodcastShow[] | null): T | string {
  if (!shows || source !== PODCASTS_PAGE_SOURCE) return source;
  return `${PODCASTS_PAGE_SOURCE}_${shows.length === 2 ? 'both' : shows[0]}`;
}

/**
 * The shows a STORED podcast sign-up asked for, read back from its source (podcast-announce, 2026-12-15): the
 * /podcasts form's podcasts_page_ccp / _ttt / _both say it; every other source (ttt_site, ttt_eden_page, older
 * forms) is Tales & Table Talk, as cleanPodcastShows decides for a sign-up that names no show.
 */
export function showsFromSource(source: string | null | undefined): PodcastShow[] {
  switch ((source ?? '').trim()) {
    case `${PODCASTS_PAGE_SOURCE}_ccp`:
      return ['ccp'];
    case `${PODCASTS_PAGE_SOURCE}_both`:
      return ['ccp', 'ttt'];
    default:
      return ['ttt'];
  }
}

/** The Resend segment names for these shows. */
export const podcastSegments = (shows: PodcastShow[]): string[] => shows.map((s) => PODCAST_SHOWS[s].segment);

/** The existing welcome is the Tales & Table Talk one; it goes only to sign-ups that asked for that show. */
export const sendsTttWelcome = (shows: PodcastShow[] | null): boolean => !!shows && shows.includes('ttt');

/**
 * The Crunchy Christian Podcast welcome (approved by Camila from the inbox proof, 2026-12-10) goes to sign-ups that
 * asked for CCP ONLY; a sign-up for both shows gets the Tales & Table Talk welcome, one email either way.
 */
export const sendsCcpWelcome = (shows: PodcastShow[] | null): boolean => !!shows && shows.length === 1 && shows[0] === 'ccp';

/** The CCP welcome's sender line, the same one email-proof uses for 'ccp'. */
export const CCP_SENDER = 'Crunchy Christian Podcast <hello@edeninstitute.health>';
export const TTT_SENDER = 'Tales & Table Talk <hello@edeninstitute.health>';
export const EDEN_SENDER = 'Camila at The Eden Institute <hello@edeninstitute.health>';

/**
 * Who an email on this list is from (resend-waitlist). 2026-12-15 (#949 review): the per-show lists keep their show's
 * name; the old both-shows 'podcast' list stays Tales & Table Talk; every other list is The Eden Institute.
 */
export function senderForList(list: string, override?: string): string {
  if (override) return override;
  if (list === 'podcast_ccp') return CCP_SENDER;
  if (list === 'podcast' || list === 'podcast_ttt') return TTT_SENDER;
  return EDEN_SENDER;
}
