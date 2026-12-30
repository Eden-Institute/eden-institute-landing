// HARD RULE (Camila, 2026-12-29): words over a background picture always sit in the shared see-through box
// (src/lib/textPanel.ts). A section that puts a full-width picture behind its content must contain that box.
// The only pictures let through are the very faint ones (10% strength or less) on dark sections and the footer.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { TEXT_PANEL, TEXT_PANEL_BACKGROUND, TEXT_PANEL_STYLE } from "@/lib/textPanel";

const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? (e.name === "test" ? [] : files(join(dir, e.name))) : /\.(astro|tsx)$/.test(e.name) ? [join(dir, e.name)] : [],
  );
const read = (f: string) => readFileSync(f, "utf8").replace(/\r\n/g, "\n");

const BOX = [TEXT_PANEL_BACKGROUND, "{TEXT_PANEL}", "{TEXT_PANEL_STYLE}"];
/** A section whose words live in a component: the component carries the box. */
const INSIDE: Record<string, string> = { "<PrintThankYou": "web/components/islands/PrintThankYou.tsx" };
const COMPONENT = /HeroBackdrop\.astro$/;

const sections = [...files("web"), ...files("src")]
  .filter((f) => !COMPONENT.test(f))
  .flatMap((f) => {
    const s = read(f);
    return [...s.matchAll(/<HeroBackdrop\b|<img\b[^>]*?absolute inset-0 w-full h-full object-cover[^>]*>/g)].map((m) => {
      const end = s.slice(m.index).search(/<\/(section|footer)>/);
      return { file: f.replace(/\\/g, "/"), tag: m[0], body: s.slice(m.index, end < 0 ? undefined : m.index! + end) };
    });
  });
const faint = (tag: string) => /opacity-\[0\.(0\d|10)\]/.test(tag);

describe("words over artwork", () => {
  it("finds the pages that have artwork behind words", () => {
    expect(sections.filter((x) => !faint(x.tag)).length).toBeGreaterThan(18);
  });
  it.each(sections.filter((x) => !faint(x.tag)).map((x) => [x.file, x] as const))("%s puts the box between them", (_f, x) => {
    const inner = Object.entries(INSIDE).filter(([tag]) => x.body.includes(tag)).map(([, f]) => read(f)).join("");
    expect(BOX.some((b) => (x.body + inner).includes(b))).toBe(true);
  });
  it("keeps one look: both forms of the box say the same thing", () => {
    expect(TEXT_PANEL).toContain(`background-color:${TEXT_PANEL_BACKGROUND}`);
    for (const v of Object.values(TEXT_PANEL_STYLE)) expect(TEXT_PANEL).toContain(String(v));
  });
});
