// Wired quiz v2 (2026-12-09): the wiring wheel (spec "What they see"): all nine wirings on a circle in their three
// groups (Thinkers, Doers, Wonderers), the home wiring filled, the top 3 bright, growing edges pale. Presentation
// only: the groups are never measured. Plain SVG, no chart library; every wiring is also named in text for screen
// readers (the list under the wheel).

import type { Domain } from "../../../supabase/functions/_shared/wired-engine";
import { GROUPS } from "../../lib/wiredResultsV2";
import { WIRING_WRITEUPS } from "../../lib/wiredWriteups";

const FOREST = "hsl(var(--eden-forest))";
const GOLD = "hsl(var(--eden-gold))";
const BARK = "hsl(var(--eden-bark))";
const PALE = "hsl(var(--eden-bark-light) / 0.6)";

export default function WiredWheel({ home, top3, label }: { home: Domain[]; top3: Domain[]; label: string }) {
  const size = 320;
  const c = size / 2;
  const r = 112;
  const order = GROUPS.flatMap((g) => g.wirings);
  // 9 points: 3 per group, 30 degrees apart, so each group sits together with a 60-degree gap before the next.
  const angle = (i: number) => {
    const g = Math.floor(i / 3);
    const k = i % 3;
    return (-90 + g * 120 - 30 + k * 30) * (Math.PI / 180);
  };
  return (
    <figure className="mt-4">
      <svg viewBox={`0 0 ${size} ${size}`} width="100%" style={{ maxWidth: 360 }} role="img" aria-label={label}>
        <circle cx={c} cy={c} r={r} fill="none" stroke={PALE} strokeWidth={1} />
        {GROUPS.map((g, gi) => {
          const a = (-90 + gi * 120) * (Math.PI / 180);
          return (
            <text key={g.key} x={c + Math.cos(a) * 62} y={c + Math.sin(a) * 62 + 4} textAnchor="middle"
              fontSize={12} fontWeight={700} fill={BARK} style={{ letterSpacing: "0.08em", textTransform: "uppercase" }}>{g.name}</text>
          );
        })}
        {order.map((d, i) => {
          const a = angle(i);
          const x = c + Math.cos(a) * r;
          const y = c + Math.sin(a) * r;
          const isHome = home.includes(d);
          const bright = top3.includes(d);
          const lx = c + Math.cos(a) * (r + 30);
          const ly = c + Math.sin(a) * (r + 30);
          return (
            <g key={d}>
              <circle cx={x} cy={y} r={isHome ? 13 : 10} fill={isHome ? FOREST : "hsl(var(--background))"}
                stroke={bright ? FOREST : PALE} strokeWidth={bright ? 2.5 : 1.5} />
              <text x={lx} y={ly + 4} textAnchor="middle" fontSize={11} fontWeight={bright ? 700 : 400}
                fill={bright ? BARK : PALE}>{WIRING_WRITEUPS[d].name}</text>
            </g>
          );
        })}
        <circle cx={c} cy={c} r={4} fill={GOLD} />
      </svg>
    </figure>
  );
}
