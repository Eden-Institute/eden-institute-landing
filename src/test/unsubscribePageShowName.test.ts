// 2026-12-15 (Camila via L1: "Yes, have L2 fix the unsubscribe page"): /unsubscribe names the podcast show from
// ?list=, only from a fixed set of names, set as text, never HTML.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const page = readFileSync(resolve(__dirname, "../../web/pages/unsubscribe.astro"), "utf8");

describe("/unsubscribe names the podcast show", () => {
  it("has a name for each podcast list, and the old both-shows list names both", () => {
    expect(page).toContain('podcast_ttt: ["Tales & Table Talk"');
    expect(page).toContain('podcast_ccp: ["Crunchy Christian Podcast"');
    expect(page).toContain('podcast: ["Camila\'s podcasts", "Tales & Table Talk and Crunchy Christian Podcast"');
  });
  it("writes the names as text only, from a fixed list", () => {
    expect(page).toContain("hasOwnProperty.call(NAMES, params.get(\"list\"))");
    expect(page).toMatch(/un-brand"\)\.textContent/);
    expect(page).not.toMatch(/innerHTML/);
  });
  it("keeps the Eden Institute wording when there is no podcast list", () => {
    expect(page).toContain('<span id="un-brand">The Eden Institute</span>');
    expect(page).toContain('Unsubscribe from <span id="un-what">Eden Institute</span> emails?');
  });
});
