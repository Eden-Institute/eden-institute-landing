// The free Week 1 Teacher's Guides end with a "Week 2 is next" page (L2 2026-12-19, scripts/add_week1_next_page.py).
// Why: the free week happens in these PDFs. 165 families opened a Week 1 page in 45 days and 99 opened a file, but only
// 4 reached a Starter page and the page's Week 2 box got 0 clicks in three designs; the Teacher's Guide ended on
// Friday's garden activity with no link. This pins the end page: one page, the approved wording (read from the site's
// own Week 2 box and STARTER_CREDIT_NOTE, so a wording change there fails here until the PDFs are rebuilt), and the
// tagged link. Fails on the old PDFs (6 pages, no links).
import { readFileSync } from "node:fs";
import { inflateSync } from "node:zlib";
import { PDFArray, PDFDict, PDFHexString, PDFName, PDFRawStream, PDFRef, PDFString, PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import { STARTER_CREDIT_NOTE } from "../../web/lib/compareOptions";

const box = readFileSync("web/components/FreeWeekDownloads.astro", "utf8");
const sproutsStory = box.match(/nextStory: "(In Week 2's story[^"]+)"/)?.[1];
// The Seedlings site line says "the last file above"; the PDF names the file instead. Everything after that phrase is
// shared, so a rewording on the site still fails here.
const seedlingsShared = box.match(/nextStory: "You already have the story[^"]*?the last file above, ([^"]+)"/)?.[1];

const CASES = [
  {
    band: "sprouts",
    file: "public/lead-magnets/hs-sprouts-w1-tg-lavender.pdf",
    heading: "Week 2 is chamomile",
    story: sproutsStory,
    url: "https://edeninstitute.health/starter?utm_source=freebies&utm_medium=print&utm_campaign=free_week_1&utm_content=sprouts_w1_tg_end",
    printed: "edeninstitute.health/starter",
  },
  {
    band: "seedlings",
    file: "public/lead-magnets/hs-seedlings-w1-tg-elderberry.pdf",
    heading: "Week 2 is tulsi",
    story:
      "You already have the story for Week 2! It's Be Still, the read-aloud that came with this free week, where Manny comes home from a long summer with a hard question. The lessons that go with it are in Weeks 1 to 9.",
    url: "https://edeninstitute.health/starter/seedlings?utm_source=freebies&utm_medium=print&utm_campaign=free_week_1&utm_content=seedlings_w1_tg_end",
    printed: "edeninstitute.health/starter/seedlings",
  },
];

// Text of a page drawn by PyMuPDF: each line is one hex string inside a TJ. Joining lines with a space restores the
// sentences that word-wrapping split.
function pageText(doc: PDFDocument, index: number): string {
  const node = doc.getPage(index).node;
  const contents = node.Contents();
  const streams = contents instanceof PDFArray ? contents.asArray() : [contents];
  let raw = "";
  for (const s of streams) {
    const obj = s instanceof PDFRef ? doc.context.lookup(s) : s;
    if (!(obj instanceof PDFRawStream)) continue;
    const filter = obj.dict.get(PDFName.of("Filter"));
    raw += (filter ? inflateSync(obj.contents) : Buffer.from(obj.contents)).toString("latin1");
  }
  const lines = [...raw.matchAll(/<([0-9a-fA-F]+)>/g)].map((m) => Buffer.from(m[1], "hex").toString("latin1"));
  return lines.join(" ").replace(/\s+/g, " ");
}

function pageLinks(doc: PDFDocument, index: number): string[] {
  const annots = doc.getPage(index).node.Annots();
  if (!annots) return [];
  return annots.asArray().flatMap((ref) => {
    const a = doc.context.lookup(ref, PDFDict).get(PDFName.of("A"));
    const action = a instanceof PDFRef ? doc.context.lookup(a, PDFDict) : (a as PDFDict | undefined);
    const uri = action?.get(PDFName.of("URI"));
    return uri instanceof PDFString || uri instanceof PDFHexString ? [uri.decodeText()] : [];
  });
}

describe("free Week 1 Teacher's Guides end with the Week 2 page", () => {
  it("reads the Sprouts and Seedlings wording from the site's Week 2 box", () => {
    expect(sproutsStory).toBeTruthy();
    expect(seedlingsShared).toBeTruthy();
    expect(CASES[1].story).toContain(seedlingsShared);
  });

  for (const c of CASES) {
    it(`${c.band}: 7 pages, the last one is the Week 2 page with the approved words`, async () => {
      const doc = await PDFDocument.load(new Uint8Array(readFileSync(c.file)));
      expect(doc.getPageCount()).toBe(7);
      const text = pageText(doc, 6);
      expect(text).toContain(c.heading);
      expect(text).toContain(c.story);
      expect(text).toContain(`Weeks 1 to 9 are a $39 instant download. ${STARTER_CREDIT_NOTE}`);
      expect(text).toContain("Get Weeks 1 to 9 for $39");
      expect(text).toContain(c.printed);
      expect(text).not.toContain("\u2014"); // no em dashes
    });

    it(`${c.band}: the button and the printed address both link to the tagged Starter page`, async () => {
      const doc = await PDFDocument.load(new Uint8Array(readFileSync(c.file)));
      expect(pageLinks(doc, 6)).toEqual([c.url, c.url]);
      // Only the end page links out; Week 1 itself is unchanged.
      for (let i = 0; i < 6; i++) expect(pageLinks(doc, i)).toEqual([]);
    });
  }
});
