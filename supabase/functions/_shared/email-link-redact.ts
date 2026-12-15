// supabase/functions/_shared/email-link-redact.ts
//
// 2026-12-15 privacy fix (ticket "Wired results link hole"): email_events kept every clicked link in full, so a
// family's private Wired results link (/wired/results?t=<signed token>) sat in the table, able to open her children's
// results for a year. resend-webhook now stores clicked links with the private part removed: the VALUE of each private
// link parameter becomes "redacted"; the page, the UTM tags and every other parameter stay, so the founder dashboard's
// per-email / per-link counts still work.
//
// Private parameters (every signed or secret code our emails put in a link): t (results, pilot, Starter, ESA,
// Back to Eden downloads), c (delete confirm, observer, teen), r (yearly retake), k (partner sample), token
// (unsubscribe, preorder response), code, sig, and pilot (the "You're in" pass, after the #).
// The SAME pattern is in supabase/migrations/20261215120000_email_events_redact_private_links.sql (the cleanup of the
// rows already stored); keep the two in step.

export const PRIVATE_LINK_PARAM = /([?&#](?:t|c|r|k|token|code|sig|pilot)=)[^&#]*/g;

/** The link with every private parameter's value replaced by "redacted". Idempotent; null stays null. */
export function redactPrivateLink(url: string | null): string | null {
  if (url === null) return null;
  return url.replace(PRIVATE_LINK_PARAM, "$1redacted");
}

/** A copy of a Resend event with data.click.link redacted (the raw payload is stored too). Other fields untouched. */
export function redactClickEvent<T>(event: T): T {
  const data = (event as { data?: { click?: { link?: unknown } } })?.data;
  const link = data?.click?.link;
  if (typeof link !== "string") return event;
  return { ...event, data: { ...data, click: { ...data!.click, link: redactPrivateLink(link) } } } as T;
}
