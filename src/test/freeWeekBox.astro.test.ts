// The two free Week 1 download pages (web/components/FreeWeekDownloads.astro): the Week 2 box must be the first
// thing after the files, carry one button (the $39 Starter), and talk about today, not Friday. 0 families clicked
// it Nov 20 - Dec 12, 2026, when it sat two phone screens down under two long quotes with two buttons.
import { experimental_AstroContainer as AstroContainer } from "astro/container";
import { beforeAll, describe, expect, it } from "vitest";

type Renderable = Parameters<AstroContainer["renderToString"]>[0];
// A glob, like the other Astro tests: tsc has no type for a direct .astro import.
const modules = import.meta.glob<{ default: unknown }>("../../web/components/FreeWeekDownloads.astro");
const CASES = [
  { band: "sprouts", plant: "chamomile", starter: "/starter", story: "Gracie pricks her finger", lastFile: "freebies-dl-sprouts-nb-save" },
  { band: "seedlings", plant: "tulsi", starter: "/starter/seedlings", story: "It&#39;s Be Still, the last file above", lastFile: "freebies-dl-seedlings-story7-save" },
] as const;

describe.each(CASES)("free Week 1 page: $band", ({ band, plant, starter, story, lastFile }) => {
  let html = "";
  let box = "";
  beforeAll(async () => {
    const { default: FreeWeekDownloads } = await modules["../../web/components/FreeWeekDownloads.astro"]();
    const container = await AstroContainer.create();
    html = await container.renderToString(FreeWeekDownloads as Renderable, { props: { band } });
    box = html.slice(html.indexOf('id="week-2"'), html.indexOf("Seeing a blank white screen?"));
  });

  it("puts Week 2 straight after the last file, before the family quotes", () => {
    const at = html.indexOf('id="week-2"');
    expect(at).toBeGreaterThan(html.indexOf(lastFile));
    expect(at).toBeLessThan(html.indexOf("What other families said"));
    expect(html.slice(html.indexOf(lastFile), at)).not.toContain("<figure");
  });

  it("has one button, the $39 Starter, with Week 2's own story", () => {
    expect(box.match(/<a\s/g)).toHaveLength(1);
    expect(box).not.toContain("<button");
    expect(html.match(/Get Weeks 1 to 9 for \$39/g)).toHaveLength(1);
    expect(box).toContain(`href="${starter}"`);
    expect(box).toContain(`data-cta="freebies-dl-${band}-next-card"`);
    expect(box).toContain("Get Weeks 1 to 9 for $39");
    expect(box).toContain(`Week 2 is ${plant}`);
    expect(box.replace(/'/g, "&#39;")).toContain(story);
    expect(box).toContain("Your $39 Starter comes off a full year later, printed or online.");
    expect(html).not.toContain("When you finish Friday");
  });

  it("points to the box from the top of the page and keeps the Online Year reachable", () => {
    expect(html.indexOf('href="#week-2"')).toBeGreaterThan(-1);
    expect(html.indexOf('href="#week-2"')).toBeLessThan(html.indexOf("-open"));
    expect(html).toContain(`href="/online-year/${band}"`);
  });

  it("still opens and saves all three files", () => {
    expect(html.match(/data-cta="freebies-dl-[a-z]+-[a-z0-9]+-open"/g)).toHaveLength(3);
    expect(html.match(/data-cta="freebies-dl-[a-z]+-[a-z0-9]+-save"/g)).toHaveLength(3);
  });
});
