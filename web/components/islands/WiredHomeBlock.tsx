// Wired quiz v2 (2026-12-09, Wired_Quiz_v2_Redesign.md "Build spec for Lane 2" item 7): the new top of the results
// page, under the approved "How God wired [Nickname]" heading and intro:
//   headline ("[Nickname] is a Maker, right now." / the blend line; Renaissance keeps its approved line instead)
//   -> Is this [Nickname]? -> "A Maker with a Designer side" + the approved pair blurb
//   -> What [Nickname] is quietly asking + What [Nickname] needs to hear from you -> On a hard day
//   -> the wiring wheel (Thinkers / Doers / Wonderers) -> Wired like [Nickname] (Bible example + homeschooled hero)
//   -> the share card.
// The deeper sections follow the home wiring (a blend: its first wiring; Renaissance: the top 1). Copy:
// web/lib/wiredResultsV2.ts (approved 12/9 19:12) + the approved write-ups and pair blurbs.

import type { Domain, Home } from "../../../supabase/functions/_shared/wired-engine";
import { fill } from "../../lib/wiredCopy";
import { DEEPER, V2_RESULTS, V2_RESULTS_DRAFT } from "../../lib/wiredResultsV2";
import { aOrAn, headlineText, homeDots } from "../../../supabase/functions/_shared/wired-v2-copy";
import { WIRING_WRITEUPS } from "../../lib/wiredWriteups";
import WiredShareCard from "./WiredShareCard";
import WiredWheel from "./WiredWheel";

const wname = (d: Domain) => WIRING_WRITEUPS[d].name;
/** "A Maker with a Designer side" / "An Organizer with a Maker side" (2026-12-12). */
function sideLine(wiring: string, side: string): string {
  return V2_RESULTS.sideLine.replace("A {wiring}", aOrAn(wiring).replace(/^a/, "A")).replace("a {side}", aOrAn(side));
}
/** Approved copy writes [Nickname]; the shared copy layer uses {name}. */
const nick = (s: string, name: string) => fill(s.replace(/\[Nickname\]/g, "{name}"), { name });


export default function WiredHomeBlock({ name, home, pairBlurb, top3 }: { name: string; home: Home; pairBlurb: string | null; top3: Domain[] }) {
  const lead: Domain = home.kind === "home" ? home.wiring : home.kind === "blend" ? home.wirings[0] : top3[0];
  const deep = DEEPER[lead];
  const w = WIRING_WRITEUPS[lead];
  const headline = headlineText(home, name, wname);
  const dots = homeDots(home, top3);
  return (
    <section className="mt-6" data-v2="home">
      {headline && <p className="font-display text-2xl" data-testid="v2-headline">{headline}</p>}
      {headline && <p className="mt-1 text-sm text-muted-foreground">{w.bibleLabel}: {w.bible}</p>}

      <h2 className="font-display text-2xl mt-8">{fill(V2_RESULTS.isThisHeading, { name })}</h2>
      <p className="mt-2">{fill(deep.isThis, { name })}</p>

      {home.kind === "home" && (
        <h3 className="font-display text-xl mt-6">{sideLine(wname(home.wiring), wname(home.side))}</h3>
      )}
      {pairBlurb && <p className={home.kind === "home" ? "mt-2" : "mt-6"}>{nick(pairBlurb, name)}</p>}

      <h2 className="font-display text-2xl mt-8">{fill(V2_RESULTS.askingHeading, { name })}</h2>
      <p className="mt-2 italic">{deep.asking}</p>
      <h2 className="font-display text-2xl mt-6">{fill(V2_RESULTS.needsHeading, { name })}</h2>
      <p className="mt-2 italic">{deep.needs}</p>

      <h2 className="font-display text-2xl mt-8">{V2_RESULTS.hardDayHeading}</h2>
      <p className="mt-2">{deep.hardDay}</p>

      <h2 className="font-display text-2xl mt-8">{fill(V2_RESULTS_DRAFT.wheelHeading, { name })}</h2>
      <WiredWheel home={dots} top3={top3} label={`${headline ?? ""} ${top3.map(wname).join(", ")}`.trim()} />

      <h2 className="font-display text-2xl mt-8">{fill(V2_RESULTS.wiredLikeHeading, { name })}</h2>
      <p className="mt-2">{w.bibleLabel}: {w.bible}</p>
      <p className="mt-2">{deep.wiredLike}</p>

      <WiredShareCard name={name} headline={headline} home={dots} top3={top3} />
    </section>
  );
}
