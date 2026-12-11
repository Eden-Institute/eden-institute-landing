// /privacy carries the Wired quiz's full privacy section, word for word from Camila's approved copy
// (docs/wired-copy/Wired_Quiz_Results_Page_Copy.md, "Privacy, full section (added to the site's
// privacy page)", approved 11/19; the grades 3-5 line approved 12/9 19:12 CT). It was approved but
// never placed on the page until 12/11; this test keeps the page and the approved copy in step.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { WIRED_PDF_COPY } from "../../supabase/functions/_shared/wired-pdf-content";

const page = readFileSync("web/pages/privacy.astro", "utf8")
  .replace(/\r\n/g, "\n")
  .replace(/&#39;/g, "'");
const section = WIRED_PDF_COPY.results["Privacy, full section (added to the site's privacy page)"];

describe("/privacy: the Wired quiz section", () => {
  it("the approved section exists in the generated copy", () => {
    expect(section?.length).toBe(8);
  });
  it("carries the approved heading as section 10", () => {
    expect(section[0].s).toBe("Heading: The Wired quiz and your children's information");
    expect(page).toContain(">10. The Wired Quiz and Your Children's Information</h2>");
  });
  it("carries every approved sentence word for word", () => {
    for (const item of section.slice(1)) expect(page).toContain(item.s);
  });
  it("keeps the 12/9 grades 3-5 line, not the old wording", () => {
    expect(page).toContain("For grades 3 to 5 you can add your child's own picks");
    expect(page).not.toContain("you answer for your younger children yourself");
  });
});
