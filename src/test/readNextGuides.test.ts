// Google titles and "Read next" links from the 2026-12-23 SEO crawl. The build checks each guide is live.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (f: string) => readFileSync(f, "utf8").replace(/\r\n/g, "\n");
const K5 = "best-christian-homeschool-science-curriculum-k-5";

describe("titles and read-next links", () => {
  it.each([
    ["web/pages/starter.astro", "Christian Homeschool Science, K-2: 9-Week Starter | Eden's Table", "Eden's Table: Sprouts Starter Unit"],
    ["web/pages/starter/seedlings.astro", "Christian Homeschool Science, 3-5: 9-Week Starter | Eden's Table", "Eden's Table: Seedlings Starter Unit"],
    ["web/pages/books.astro", "Printed Christian Homeschool Science, K-2 and 3-5 | Eden's Table", "Eden's Table: Sprouts Printed Curriculum Set"],
  ])("%s: page title set, product name untouched", (file, title, product) => {
    const p = read(file);
    expect(p).toContain(`title: "${title}"`);
    expect(p).toContain(`name: "${product}"`);
  });
  it.each([
    ["web/pages/homeschool.astro", K5],
    ["web/pages/esa/index.astro", "esa-science-curriculum"],
    ["web/pages/esa/[state].astro", "esa-science-curriculum"],
    ["web/pages/esa/florida.astro", "esa-science-curriculum"],
    ["web/pages/homeschool/[grade].astro", "how-to-teach-kindergarten-science"],
    ["web/pages/curriculum-finder.astro", "when-to-buy-homeschool-curriculum"],
  ])("%s links the guide once", (file, slug) => {
    expect(read(file).match(/<ReadNextGuide /g)).toHaveLength(1);
    expect(read(file)).toContain(`<ReadNextGuide slug="${slug}"`);
  });
  it.each([
    ["is-herbalism-witchcraft", K5],
    ["herbs-in-the-bible", K5],
    ["charlotte-mason-nature-study", "christian-nature-study-curriculum"],
    ["free-nature-study-week", "christian-nature-study-curriculum"],
    ["how-to-evaluate-christian-homeschool-curriculum", "when-to-buy-homeschool-curriculum"],
  ])("guide %s keeps its three related links and adds one", (guide, slug) => {
    const front = read(`web/content/learn/${guide}.md`).split("\n---")[0];
    expect(front).toContain(`\nalsoRead: ${slug}\n`);
    expect(front.split("\nrelated:\n")[1].match(/^ {2}- \S+$/gm)).toHaveLength(3);
  });
});
