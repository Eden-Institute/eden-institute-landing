// supabase/functions/_shared/wired-v2-copy.ts
//
// Wired quiz v2 (2026-12-09): the headline words, in ONE place for the results page (web/lib/wiredResultsV2.ts
// re-exports them), the free results PDF, the Blueprint cover and the Family Map. Spec "What they see" (approved
// 12/9 6:55 PM CT): "[Nickname] is a Maker, right now." / "[Nickname] is a Maker-Designer blend, right now."
// Tiny and dependency-free on purpose: the browser bundle imports it.

import type { Domain, Home } from './wired-engine.ts';

export const V2_HEADLINE = '{name} is a {wiring}, right now.';

/** "a Maker" / "an Organizer" (2026-12-12): the approved templates say "a"; a wiring that starts with a vowel needs "an". */
export function aOrAn(wiring: string): string {
  return /^[aeiou]/i.test(wiring) ? `an ${wiring}` : `a ${wiring}`;
}

/** The three groups (presentation only, never measured), APPROVED 12/9 6:55 PM CT; the wheel goes round in this order. */
export const WIRED_GROUPS: { key: 'thinkers' | 'doers' | 'wonderers'; name: string; blurb: string; wirings: Domain[] }[] = [
  { key: 'thinkers', name: 'Thinkers', blurb: 'words, numbers, pictures', wirings: ['storyteller', 'organizer', 'designer'] },
  { key: 'doers', name: 'Doers', blurb: 'hands, music, people', wirings: ['maker', 'psalmist', 'connector'] },
  { key: 'wonderers', name: 'Wonderers', blurb: 'inner life, creation, faith', wirings: ['ponderer', 'cultivator', 'seeker'] },
];

/** A wiring's angle on the wheel (radians, 0 = 3 o'clock): 3 per group, 30 degrees apart, groups 120 degrees apart. */
export function wheelAngle(i: number): number {
  const g = Math.floor(i / 3);
  return (-90 + g * 120 - 30 + (i % 3) * 30) * (Math.PI / 180);
}

/** DRAFT (on her go tap): the Family Map's wheel page heading. */
export const FAMILY_WHEEL_HEADING = "Your family's wiring wheel";
export const V2_HEADLINE_BLEND = '{name} is a {a}-{b} blend, right now.';

/** The headline for a home wiring; null for a Renaissance profile (its approved line stands instead). */
export function headlineText(home: Home, name: string, wiringName: (d: Domain) => string): string | null {
  if (home.kind === 'renaissance') return null;
  if (home.kind === 'blend') {
    return V2_HEADLINE_BLEND.replace('a {a}', aOrAn(wiringName(home.wirings[0]))).replace('{b}', wiringName(home.wirings[1])).replace('{name}', () => name);
  }
  return V2_HEADLINE.replace('a {wiring}', aOrAn(wiringName(home.wiring))).replace('{name}', () => name);
}

/** The wirings a wheel fills in as home: the home wiring, both halves of a blend, or the top 1 for Renaissance. */
export function homeDots(home: Home, top3: Domain[]): Domain[] {
  return home.kind === 'home' ? [home.wiring] : home.kind === 'blend' ? [...home.wirings] : top3.slice(0, 1);
}
