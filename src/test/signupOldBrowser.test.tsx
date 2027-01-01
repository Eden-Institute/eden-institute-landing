// 2027-01-01: a mother on Safari 15.1 could not get the free week. The form called
// crypto.randomUUID(), which that browser does not have, before it sent anything.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const invoke = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { functions: { invoke: (...a: unknown[]) => invoke(...a) } },
}));
vi.mock("@/lib/metaPixel", () => ({ metaTrack: vi.fn() }));
vi.mock("@/lib/pinterestTag", () => ({ pinSetHashedEmail: vi.fn(() => Promise.resolve()), pinTrack: vi.fn() }));
vi.mock("@/lib/emailSubmit", () => ({ trackEmailSubmit: vi.fn(), trackInternalLinkClick: vi.fn() }));

import WaitlistModal from "@/components/landing/WaitlistModal";
import { newId } from "@/lib/randomId";
import { FREE_WEEK_MODAL, HOMESCHOOL_AUDIENCE_ID } from "../../web/lib/freeWeekModal";

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe("sign-up in a browser without crypto.randomUUID", () => {
  beforeEach(() => {
    invoke.mockReset();
    const real = globalThis.crypto;
    vi.stubGlobal("crypto", { getRandomValues: (a: Uint8Array) => real.getRandomValues(a) });
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("newId still gives a different valid v4 id each time", () => {
    const ids = Array.from({ length: 200 }, newId);
    for (const id of ids) expect(id).toMatch(UUID_V4);
    expect(new Set(ids).size).toBe(200);
  });

  it("sends the free-week sign-up for both bands", async () => {
    for (const m of [FREE_WEEK_MODAL.seedlings, FREE_WEEK_MODAL.sprouts]) {
      invoke.mockResolvedValue({ data: { success: true, welcome_email_sent: true }, error: null });
      render(
        <WaitlistModal open onOpenChange={() => {}} audienceId={HOMESCHOOL_AUDIENCE_ID} source={m.source}
          title={m.title} submitLabel={m.submitLabel} successMessage={m.successMessage} />,
      );
      fireEvent.change(screen.getByPlaceholderText("Your first name"), { target: { value: "Ruth" } });
      fireEvent.change(screen.getByPlaceholderText("your@email.com"), { target: { value: "ruth@gmail.com" } });
      fireEvent.click(screen.getByRole("button", { name: m.submitLabel }));
      await waitFor(() => expect(screen.getByText(m.successMessage)).toBeTruthy());
      const [fn, opts] = invoke.mock.calls.at(-1) as [string, { body: { source: string; fbEventId: string } }];
      expect(fn).toBe("resend-waitlist");
      expect(opts.body.source).toBe(m.source);
      expect(opts.body.fbEventId).toMatch(UUID_V4);
      cleanup();
    }
  });
});

it("no browser code calls crypto.randomUUID directly", () => {
  const hits: string[] = [];
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) { if (e.name !== "test" && e.name !== "node_modules") walk(p); }
      else if (/\.(tsx?|astro)$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) && e.name !== "randomId.ts"
        && readFileSync(p, "utf8").includes("randomUUID(")) hits.push(p);
    }
  };
  walk("src");
  walk("web");
  expect(hits).toEqual([]);
});

// 2027-01-01: the free-week button on both Online Year pages opened nothing, because the page never
// mounted the form. Keep the two together.
it("the Online Year pages mount the free-week form their button opens", () => {
  const sales = readFileSync("web/components/OnlineYearSales.astro", "utf8");
  expect(sales).toContain("freeWeekButtonHtml(");
  expect(sales).toMatch(/<WaitlistController client:only="react" \/>/);
});
