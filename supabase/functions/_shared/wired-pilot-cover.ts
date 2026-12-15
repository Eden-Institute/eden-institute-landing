// supabase/functions/_shared/wired-pilot-cover.ts
//
// A tester's 3rd child (ticket 1.4f, APPROVED by Camila 2026-12-14 in the LNP chat: "Yes, let the free Family Map
// cover up to 5"). Her free Family Map (the pilot_family_map unlock, Survey 2) covers up to 5 children whenever each
// child is added. The unlock itself happens in the database, inside wired_submit, under the family lock
// (public.wired_pilot_cover_child, migration 20261214180000), so it is in place before the save reports `unlocked`.
// This file only works out which tester words a STILL-LOCKED child gets on the results page (wired-results):
//   'surveys'  no free Family Map yet, and this child is one of the first 5 on file (wired_pilot_grant covers the
//              first 5 by created_at): "Finish Surveys 1 and 2 to open [Nickname]'s full results..." + "Go to my surveys"
//   'full'     5 children are covered (or, before Survey 2, this child is the 6th or later): "...and all 5 are in."
//   null       neither (a locked child with room under a granted map: only a child quizzed before this change went
//              live, or after a covered child was removed). The page then keeps today's line without buttons.
// Words: web/lib/wiredCopy.ts (Wired_Quiz_Pilot_Pieces.md section 12). Testers only; nobody else reads this.

import { type Db, pg } from "./wired-submit-flow.ts";

/** The children a Family Map includes (the approved "$47 for up to 5 kids"; wired_pilot_grant's `limit 5`). */
export const PILOT_MAP_CHILDREN = 5;

export type PilotLock = "surveys" | "full" | null;

/**
 * Pure: `live` = the family's children that are not removed, oldest first; `mapChildIds` = every pilot_family_map
 * unlock's child for the family (an empty list = no free Family Map yet).
 */
export function pilotLock(childId: string, live: { id: string }[], mapChildIds: (string | null)[]): PilotLock {
  if (mapChildIds.length) {
    const liveIds = new Set(live.map((k) => k.id));
    const covered = new Set(mapChildIds.filter((id): id is string => !!id && liveIds.has(id))).size;
    return covered >= PILOT_MAP_CHILDREN ? "full" : null;
  }
  const at = live.findIndex((k) => k.id === childId);
  if (at < 0) return null;
  return at < PILOT_MAP_CHILDREN ? "surveys" : "full";
}

/** The tester words for each locked child of this family (reads only this family's rows). */
export async function pilotLocks(db: Db, familyId: string, lockedIds: string[]): Promise<Map<string, PilotLock>> {
  const out = new Map<string, PilotLock>();
  if (!lockedIds.length) return out;
  const [live, unlocks] = await Promise.all([
    pg<{ id: string }[]>(db, `wired_children?family_id=eq.${familyId}&removed_at=is.null&select=id&order=created_at.asc`),
    pg<{ child_id: string | null }[]>(db, `wired_unlocks?family_id=eq.${familyId}&product=eq.pilot_family_map&select=child_id`),
  ]);
  const mapIds = (unlocks ?? []).map((u) => u.child_id);
  for (const id of lockedIds) out.set(id, pilotLock(id, live ?? [], mapIds));
  return out;
}
