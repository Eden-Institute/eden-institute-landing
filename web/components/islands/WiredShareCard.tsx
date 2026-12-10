// Wired quiz v2 (2026-12-09, spec item 8): the share card. A square PNG drawn on this device from the nickname and the
// result only (never an email, a grade or a score), saved by the parent with a download link; nothing is uploaded or
// sent anywhere. "Copy the quiz link" copies the UTM-tagged tester link (web/lib/wiredResultsV2.ts SHARE_LINK).
// Screen words: V2_RESULTS_DRAFT (on her go tap). The card itself carries the approved heading and headline.

import { useState } from "react";
import type { Domain } from "../../../supabase/functions/_shared/wired-engine";
import { fill, RESULTS } from "../../lib/wiredCopy";
import { GROUPS, SHARE_LINK, V2_RESULTS_DRAFT } from "../../lib/wiredResultsV2";
import { WIRING_WRITEUPS } from "../../lib/wiredWriteups";

const btn = "inline-flex items-center justify-center font-accent text-sm tracking-[0.2em] uppercase font-bold px-6 py-3 rounded-md";
const forest = { backgroundColor: "hsl(var(--eden-forest))", color: "hsl(var(--eden-cream))" };

// Card colors (a canvas cannot read CSS variables): the site's own --eden-cream / forest / bark / gold (src/index.css).
const CREAM = "hsl(40, 40%, 97%)";
const FOREST = "hsl(150, 35%, 18%)";
const BARK = "hsl(30, 25%, 12%)";
const GOLD = "hsl(40, 55%, 50%)";
const PALE = "hsl(30, 10%, 65%)";

/** Wrap text to a width; returns the lines. */
function lines(ctx: CanvasRenderingContext2D, text: string, width: number): string[] {
  const out: string[] = [];
  let cur = "";
  for (const word of text.split(" ")) {
    const next = cur ? `${cur} ${word}` : word;
    if (ctx.measureText(next).width > width && cur) { out.push(cur); cur = word; } else cur = next;
  }
  if (cur) out.push(cur);
  return out;
}

/** Draws the card; returns null where canvas is unavailable (tests, very old browsers). */
export function drawCard(name: string, headline: string | null, home: Domain[], top3: Domain[]): HTMLCanvasElement | null {
  const c = document.createElement("canvas");
  c.width = 1080;
  c.height = 1080;
  const ctx = c.getContext?.("2d");
  if (!ctx) return null;
  ctx.fillStyle = CREAM;
  ctx.fillRect(0, 0, 1080, 1080);
  ctx.strokeStyle = GOLD;
  ctx.lineWidth = 6;
  ctx.strokeRect(40, 40, 1000, 1000);
  ctx.textAlign = "center";
  ctx.fillStyle = BARK;
  ctx.font = "bold 64px Georgia, serif";
  let y = 190;
  for (const l of lines(ctx, fill(RESULTS.heading, { name }), 880)) { ctx.fillText(l, 540, y); y += 76; }
  ctx.fillStyle = FOREST;
  ctx.font = "italic 48px Georgia, serif";
  y += 20;
  const head = headline ?? top3.map((d) => WIRING_WRITEUPS[d].name).join(" · ");
  for (const l of lines(ctx, head, 880)) { ctx.fillText(l, 540, y); y += 60; }
  // The three groups, home wirings bold and forest, the rest of the top 3 bark, growing edges pale.
  y = Math.max(y + 40, 520);
  for (const g of GROUPS) {
    ctx.fillStyle = GOLD;
    ctx.font = "bold 30px Arial, sans-serif";
    ctx.fillText(g.name.toUpperCase(), 540, y);
    y += 46;
    ctx.font = "34px Arial, sans-serif";
    const xs = [270, 540, 810];
    g.wirings.forEach((d, i) => {
      const isHome = home.includes(d);
      ctx.fillStyle = isHome ? FOREST : top3.includes(d) ? BARK : PALE;
      ctx.font = `${isHome ? "bold " : ""}34px Arial, sans-serif`;
      ctx.fillText(WIRING_WRITEUPS[d].name, xs[i], y);
    });
    y += 84;
  }
  ctx.fillStyle = BARK;
  ctx.font = "28px Arial, sans-serif";
  ctx.fillText(V2_RESULTS_DRAFT.cardFooter, 540, 1000);
  return c;
}

export default function WiredShareCard({ name, headline, home, top3 }: { name: string; headline: string | null; home: Domain[]; top3: Domain[] }) {
  const [url, setUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  function make() {
    const c = drawCard(name, headline, home, top3);
    if (c) setUrl(c.toDataURL("image/png"));
  }
  return (
    <section className="mt-8 rounded-md p-5" style={{ backgroundColor: "hsl(var(--eden-cream))" }} data-v2="share">
      <h2 className="font-display text-xl">{fill(V2_RESULTS_DRAFT.shareHeading, { name })}</h2>
      <p className="mt-2 text-sm">{fill(V2_RESULTS_DRAFT.shareLine, { name })}</p>
      <div className="flex flex-wrap gap-3 mt-4">
        {url
          ? <a className={btn} style={forest} href={url} download={`${name.replace(/[^A-Za-z0-9]+/g, "-") || "wired"}-wiring.png`}>{V2_RESULTS_DRAFT.shareButton}</a>
          : <button type="button" className={btn} style={forest} onClick={make}>{V2_RESULTS_DRAFT.shareButton}</button>}
        <button type="button" className="text-sm underline" onClick={() => {
          void navigator.clipboard?.writeText(SHARE_LINK).then(() => setCopied(true)).catch(() => {});
        }}>{copied ? V2_RESULTS_DRAFT.copied : V2_RESULTS_DRAFT.copyLink}</button>
      </div>
      {url && <img src={url} alt={headline ?? fill(RESULTS.heading, { name })} className="mt-4 rounded-md" style={{ maxWidth: 320 }} />}
    </section>
  );
}
