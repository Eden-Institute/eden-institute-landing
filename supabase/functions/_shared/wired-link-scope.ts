// supabase/functions/_shared/wired-link-scope.ts
//
// 2026-12-15 privacy fix (ticket "Wired results link hole", Lane 2): which results link the QUIZ SCREEN may hold.
//
// Before: wired-submit answered every saved quiz with a link to the WHOLE family (signWiredToken, purpose 'results',
// no child), keyed only by the email typed into the quiz. Anyone could type another mom's address and open her
// children's results (a repeat quiz, a made-up new child, using her address first, or her own-questions set).
//
// The rule now:
//   - the screen may open only the child just finished: a one-child results link (the token's `c`, which
//     wired-token.ts already carries; no new kind of link);
//   - the family link goes by email only (email 1, the emails after it, and the private-link email on a repeat quiz);
//   - where she came in through her OWN private link (a family-wide results link saved on her device, sent as
//     x-wired-pass) or her tester pass (the "You're in" pilot pass), nothing changes: she gets the family link.
// Every reader of a results link obeys a one-child link through grantCovers().

// Round 2 (independent review, 2026-12-15):
//   - an EXISTING child (her nickname, any year, or a child_id) is never written by a quiz that does not prove the
//     family: wired-submit answers like a repeat (409, the link by email) and writes nothing (existingChild below);
//   - her yearly-retake link (x-wired-retake) proves that ONE child, so the July retest still saves;
//   - her saved family-wide results link rides in its own header (x-wired-results), so a pilot pass or the preview
//     pass in x-wired-pass never hides it.

import { signWiredToken, verifyWiredToken, type WiredGrant } from './wired-token.ts';
import { PASS_HEADER, type WiredAccess } from './wired-pilot-pass.ts';
import { type Db, pg } from './wired-submit-flow.ts';
import { quizYear } from './wired-engine.ts';
import type { Submission } from './wired-submit-core.ts';

/** Her saved results link (the device's, whatever pass rides in x-wired-pass). */
export const RESULTS_HEADER = 'x-wired-results';
/** Her July yearly-retake link (the ?r= the retake page keeps for the tab). */
export const RETAKE_HEADER = 'x-wired-retake';

/** True when this link opens this child: a family link opens every child, a one-child link only its own. */
export function grantCovers(grant: Pick<WiredGrant, 'childId'>, childId: string): boolean {
  return !grant.childId || grant.childId === childId;
}

/** What the request proves about who is asking. */
export interface LinkProof {
  /** The family of a family-wide results link sent with the request (x-wired-results, else x-wired-pass), else null. */
  familyId: string | null;
  /** In through her own tester pass (the pilot token): the quiz is saved under the address she applied with. */
  testerPass: boolean;
  /** A valid yearly-retake link: it proves its ONE child (and that child's family), nothing more. */
  retake: { familyId: string; childId: string } | null;
}

/** Throws only when WIRED_LINK_SECRET is missing (a server fault, like verifyWiredToken). */
export async function linkProof(req: Request, access: WiredAccess): Promise<LinkProof> {
  const testerPass = access.ok && access.via === 'tester' && access.tester.via === 'pilot';
  let familyId: string | null = null;
  for (const h of [RESULTS_HEADER, PASS_HEADER]) {
    const grant = await verifyWiredToken(req.headers.get(h), 'results');
    if (grant && !grant.childId) { familyId = grant.familyId; break; }
  }
  const r = await verifyWiredToken(req.headers.get(RETAKE_HEADER), 'retake');
  return { familyId, testerPass, retake: r?.childId ? { familyId: r.familyId, childId: r.childId } : null };
}

/** Her own family, proven: her tester pass, or her own family-wide link for exactly this family. */
export function provesFamily(proof: LinkProof, familyId: string): boolean {
  return proof.testerPass || (proof.familyId !== null && proof.familyId === familyId);
}

/** This one child, proven: her family proven, or her yearly-retake link for exactly this child of this family. */
export function provesChild(proof: LinkProof, familyId: string, childId: string): boolean {
  return provesFamily(proof, familyId) || (proof.retake !== null && proof.retake.familyId === familyId && proof.retake.childId === childId);
}

/** The family that already has this address, or null. */
export async function addressFamily(db: Db, email: string): Promise<string | null> {
  return (await pg<{ id: string }[]>(db, `wired_families?email=eq.${encodeURIComponent(email)}&select=id&limit=1`))?.[0]?.id ?? null;
}

/**
 * The child of the address's family a child quiz would write to: the child_id sent (when it is this family's), else a
 * live child with the same nickname (case-insensitive, any year), as wired_submit matches it. Null = a new child (or
 * a child_id that is not this family's, which wired_submit answers unknown_child without writing a child).
 * `thisYear` = mom's quiz for that child is already in this quiz year (picks the screen line).
 */
export async function existingChild(db: Db, familyId: string, sub: Pick<Submission, 'child' | 'child_id'>, now: Date = new Date()):
  Promise<{ childId: string; thisYear: boolean } | null> {
  if (!sub.child) return null;
  let childId: string | null = null;
  if (sub.child_id) {
    childId = (await pg<{ id: string }[]>(db,
      `wired_children?id=eq.${sub.child_id}&family_id=eq.${familyId}&removed_at=is.null&select=id&limit=1`))?.[0]?.id ?? null;
  } else {
    const want = sub.child.nickname.trim().toLowerCase();
    const kids = await pg<{ id: string; nickname: string }[]>(db,
      `wired_children?family_id=eq.${familyId}&removed_at=is.null&select=id,nickname&order=created_at.asc`);
    childId = (kids ?? []).find((k) => k.nickname.trim().toLowerCase() === want)?.id ?? null;
  }
  if (!childId) return null;
  const done = await pg<unknown[]>(db,
    `wired_sessions?child_id=eq.${childId}&family_id=eq.${familyId}&rater_role=eq.mom&quiz_year=eq.${quizYear(now)}&completed_at=not.is.null&is_pilot_retake=eq.false&select=id&limit=1`);
  return { childId, thisYear: (done ?? []).length > 0 };
}

/** The results link the quiz screen gets: the whole family only when proven, else the one child just finished. */
export async function screenToken(familyId: string, childId: string | undefined, proven: boolean): Promise<string> {
  if (proven) return await signWiredToken({ familyId, purpose: 'results' });
  if (!childId) throw new Error('screenToken: an unproven save has no family link to give');
  return await signWiredToken({ familyId, purpose: 'results', childId });
}
