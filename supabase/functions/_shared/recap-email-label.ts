// supabase/functions/_shared/recap-email-label.ts
//
// The row label the evening recap gives an email_events row (Lane 1, 2026-12-19, Camila's tap "Fix the nightly
// recap"). Friday list emails go out as Resend Broadcasts, which carry no tags, so their events have no email_key
// and the recap used to lump them all under '(untagged)'. Resend does put the Broadcast's id on every one of those
// events (raw.data.broadcast_id), so the recap now names the list email instead.

export const UNTAGGED_LABEL = '(untagged)';

/** Label for one event: its email_key; else "List email: <Broadcast name>" (or the id's first 8 characters when
 *  the name could not be read); else '(untagged)'. */
export function recapEmailLabel(
  e: { email_key: string | null; broadcast_id?: string | null },
  broadcastNames: ReadonlyMap<string, string>,
): string {
  if (e.email_key) return e.email_key;
  const id = e.broadcast_id?.trim();
  if (id) return `List email: ${broadcastNames.get(id) ?? id.slice(0, 8)}`;
  return UNTAGGED_LABEL;
}

/** The distinct Broadcast ids among events that have no email_key, at most `max` of them (each costs one
 *  Resend read, and Resend allows a few requests a second). */
export function broadcastIdsToName(
  events: ReadonlyArray<{ email_key: string | null; broadcast_id?: string | null }>,
  max = 10,
): string[] {
  const ids = new Set<string>();
  for (const e of events) {
    const id = e.broadcast_id?.trim();
    if (!e.email_key && id) ids.add(id);
    if (ids.size >= max) break;
  }
  return [...ids];
}
