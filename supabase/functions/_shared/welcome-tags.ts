// Resend tags for the welcome email resend-waitlist sends at sign-up (Lane 1, 2026-12-18).
//
// Since at least 2026-09-03 every welcome email went out with NO tags, so resend-webhook stored its opens and
// clicks with email_key = null and the founder evening recap showed them as "(untagged)" (550 events to 12/18,
// e.g. "Your Seedlings Week 1 (Elderberry) is ready"). Every other send (nurture-emails, quiz Email 1) tags
// campaign + email_key; resend-webhook reads both (tagValue). The welcome key doubles as both values, matching
// the welcome links' utm_campaign (sprouts_magnet, seedlings_magnet, homeschool, back_to_eden_ch1, podcast, ...),
// and what free_week_conversion.py already looks for (email_key in sprouts_magnet / seedlings_magnet).
//
// Resend allows only ASCII letters, numbers, underscores and dashes in a tag (max 256 chars), so anything else
// becomes "_". An empty key sends no tags rather than a tag Resend would reject.

export type ResendTag = { name: string; value: string };

export function welcomeTagValue(key: string): string {
  return key.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 256);
}

export function welcomeTags(welcomeKey: string | null | undefined): ResendTag[] {
  const v = welcomeTagValue((welcomeKey ?? '').trim());
  if (!v) return [];
  return [
    { name: 'campaign', value: v },
    { name: 'email_key', value: v },
  ];
}
