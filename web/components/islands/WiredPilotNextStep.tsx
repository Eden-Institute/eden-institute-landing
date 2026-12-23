// The results page's tester box (2026-11-30, approved 18:48 CT, Wired_Quiz_Pilot_Pieces.md section 8): a SELECTED
// pilot tester whose next step is Survey 1 is told where it is. Why: the quiz sends her to /wired/results and
// nothing there pointed at Survey 1, which lives only on /wired/pilot. It asks wired-pilot {action: 'status'}
// (the same call the tester page makes) and shows nothing for anyone else: a paying family (selected: false),
// a tester past Survey 1, the pilot switch off, or any failed call. Gone once Survey 1 is done.
// 2026-12-23: also nothing on a one-child link for a child who is not the family's survey child (survey_on_family_link):
// email 1 names the survey child and carries the family link, so Survey 1 is taken there.
import { useEffect, useState } from "react";
import { pilot } from "../../lib/wiredApi";
import { fillNickname, PILOT_NEXT_STEP } from "../../../supabase/functions/_shared/wired-pilot-next-step";

export default function WiredPilotNextStep({ token }: { token: string }) {
  const [nickname, setNickname] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    Promise.resolve()
      .then(() => pilot({ action: "status", token }))
      .then(({ status, data }) => {
        const d = data as { selected?: boolean; next?: string; child?: { nickname?: string } | null; survey_on_family_link?: boolean };
        if (live && status === 200 && d?.selected === true && d.next === "ux" && d.survey_on_family_link !== true && d.child?.nickname) setNickname(d.child.nickname);
      })
      .catch(() => { /* no box */ });
    return () => { live = false; };
  }, [token]);
  if (!nickname) return null;
  return (
    <div className="rounded-md p-4 mb-6" data-wired-pilot-next-step
      style={{ backgroundColor: "hsl(var(--eden-cream))", border: "1px solid hsl(var(--eden-gold) / 0.5)" }}>
      <p className="font-body text-base">{fillNickname(PILOT_NEXT_STEP.box, nickname)}</p>
      <a href={`/wired/pilot?t=${encodeURIComponent(token)}`}
        className="inline-block mt-3 rounded-md px-5 py-2 font-body font-semibold"
        style={{ backgroundColor: "hsl(var(--eden-forest))", color: "white" }}>{PILOT_NEXT_STEP.button}</a>
    </div>
  );
}
