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

import { signWiredToken, verifyWiredToken, type WiredGrant } from './wired-token.ts';
import { PASS_HEADER, type WiredAccess } from './wired-pilot-pass.ts';

/** True when this link opens this child: a family link opens every child, a one-child link only its own. */
export function grantCovers(grant: Pick<WiredGrant, 'childId'>, childId: string): boolean {
  return !grant.childId || grant.childId === childId;
}

/** What the request proves about who is asking. */
export interface LinkProof {
  /** The family of a family-wide results link sent with the request (x-wired-pass), else null. */
  familyId: string | null;
  /** In through her own tester pass (the pilot token): the quiz is saved under the address she applied with. */
  testerPass: boolean;
}

/** Throws only when WIRED_LINK_SECRET is missing (a server fault, like verifyWiredToken). */
export async function linkProof(req: Request, access: WiredAccess): Promise<LinkProof> {
  const testerPass = access.ok && access.via === 'tester' && access.tester.via === 'pilot';
  const grant = await verifyWiredToken(req.headers.get(PASS_HEADER), 'results');
  return { familyId: grant && !grant.childId ? grant.familyId : null, testerPass };
}

/** Her own family, proven: her tester pass, or her own family-wide link for exactly this family. */
export function provesFamily(proof: LinkProof, familyId: string): boolean {
  return proof.testerPass || (proof.familyId !== null && proof.familyId === familyId);
}

/** The results link the quiz screen gets: the whole family only when proven, else the one child just finished. */
export async function screenToken(familyId: string, childId: string | undefined, proven: boolean): Promise<string> {
  if (proven) return await signWiredToken({ familyId, purpose: 'results' });
  if (!childId) throw new Error('screenToken: an unproven save has no family link to give');
  return await signWiredToken({ familyId, purpose: 'results', childId });
}
