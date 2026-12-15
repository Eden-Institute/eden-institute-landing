// supabase/functions/_shared/email-link-redact.ts
//
// 2026-12-15 privacy fix (ticket "Wired results link hole"): email_events kept every clicked link in full, so a
// family's private Wired results link (/wired/results?t=<signed token>) sat in the table, able to open her children's
// results for a year. resend-webhook now stores clicked links with the private part removed: the VALUE of each private
// link parameter becomes "redacted"; the page, the UTM tags and every other parameter stay, so the founder dashboard's
// per-email / per-link counts still work.
//
// Only OUR links are touched (round 2): a link whose host is edeninstitute.health or one of its subdomains, or this
// project's own Supabase host (its functions carry the unsubscribe and download tokens). Anybody else's link keeps its
// parameters as they are (YouTube's &t= is a start time, not a secret).
//
// Private parameters (every signed or secret code our emails put in a link): t (results, pilot, Starter, ESA,
// Back to Eden downloads), c (delete confirm, observer, teen), r (yearly retake), k (partner sample), token
// (unsubscribe, preorder response), access (guide access, _shared/guide-access.ts), code, sig, and pilot (the
// "You're in" pass, after the #).
// The SAME two patterns are in supabase/migrations/20261215120000_email_events_redact_private_links.sql (the cleanup
// of the rows already stored); email-link-redact.test.ts checks the two stay in step.

export const OWN_LINK_HOST = /^https?:\/\/([a-z0-9-]+\.)*(edeninstitute\.health|noeqztssupewjidpvhar\.supabase\.co)([:/?#]|$)/i;
export const PRIVATE_LINK_PARAM = /([?&#](?:t|c|r|k|token|code|sig|pilot|access)=)[^&#]*/g;

/** One of our links with every private parameter's value replaced by "redacted". Idempotent; others and null unchanged. */
export function redactPrivateLink(url: string | null): string | null {
  if (url === null || !OWN_LINK_HOST.test(url)) return url;
  return url.replace(PRIVATE_LINK_PARAM, "$1redacted");
}

/** A copy of a Resend event with data.click.link redacted (the raw payload is stored too). Other fields untouched. */
export function redactClickEvent<T>(event: T): T {
  const data = (event as { data?: { click?: { link?: unknown } } })?.data;
  const link = data?.click?.link;
  if (typeof link !== "string") return event;
  return { ...event, data: { ...data, click: { ...data!.click, link: redactPrivateLink(link) } } } as T;
}
