// /affiliates apply page (2026-12-17, Camila's yes via AFF). Pins:
//   - the form posts to the existing submit-partner-inquiry function as a "creator" inquiry from
//     source page "affiliates", every answer in the row (labelled lines in message), nothing minted
//   - the required fields really are required, and the thank-you shows only after a saved row
//   - the offer on the page is Camila's DM wording, incl. 15% at 25,000+ followers; no em dashes
//   - the page is in the sitemap list

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const invoke = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { functions: { invoke: (...a: unknown[]) => invoke(...a) } },
}));
const metaTrack = vi.fn();
vi.mock("@/lib/metaPixel", () => ({ metaTrack: (...a: unknown[]) => metaTrack(...a) }));

import { FunctionsHttpError } from "@supabase/supabase-js";

import AffiliateApplyForm, {
  AFFILIATE_ORG_NAME,
  AFFILIATE_SOURCE_PAGE,
  affiliateInquiryBody,
  buildAffiliateMessage,
} from "../../web/components/islands/AffiliateApplyForm";
import { STATIC_PATHS } from "../../web/lib/sitemapStaticPaths";

const ROOT = join(__dirname, "..", "..");
const PAGE = readFileSync(join(ROOT, "web", "pages", "affiliates.astro"), "utf8").replace(/\r\n/g, "\n");
const TEMPLATE = PAGE.slice(PAGE.indexOf("\n---", 3) + 4);

const ANSWERS = {
  firstName: " Jane ", lastName: "Doe", email: " jane@example.com ", mainLink: "https://instagram.com/janedoe",
  otherLinks: "", followers: "8,000 on Instagram", kids: "5 and 8", howShare: "A reel of our weekly plant walk.", faith: "",
};

beforeEach(() => {
  invoke.mockReset();
  metaTrack.mockReset();
});
afterEach(() => cleanup());

describe("what an application sends", () => {
  it("goes to submit-partner-inquiry as a creator inquiry from /affiliates, with every answer", () => {
    const body = affiliateInquiryBody(ANSWERS);
    expect(body).toMatchObject({
      inquiryType: "creator",
      sourcePage: AFFILIATE_SOURCE_PAGE,
      name: "Jane Doe",
      email: "jane@example.com",
      orgName: AFFILIATE_ORG_NAME,
      website: "https://instagram.com/janedoe",
      audienceSize: "8,000 on Instagram",
      groupSize: null,
    });
    expect(AFFILIATE_SOURCE_PAGE).toBe("affiliates");
    expect(body.message).toBe(
      [
        "AFFILIATE APPLICATION (from /affiliates)",
        "Other links: (none)",
        "Kids' ages / grades: 5 and 8",
        "How I would share Eden's Table: A reel of our weekly plant walk.",
        "Faith (optional): (skipped)",
      ].join("\n"),
    );
    // Nothing about a code: AFF vets and Camila says yes before any code exists.
    expect(Object.keys(body).sort()).toEqual(["audienceSize", "email", "groupSize", "inquiryType", "message", "name", "orgName", "sourcePage", "website"]);
  });

  it("stays under the function's 5,000-character message cap even with long answers", () => {
    const long = "x".repeat(10_000);
    const msg = buildAffiliateMessage({ ...ANSWERS, otherLinks: long, kids: long, howShare: long, faith: long });
    expect(msg.length).toBeLessThan(5000);
  });
});

describe("the form", () => {
  const fill = () => {
    fireEvent.change(screen.getByLabelText("First name"), { target: { value: "Jane" } });
    fireEvent.change(screen.getByLabelText("Last name"), { target: { value: "Doe" } });
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "jane@example.com" } });
    fireEvent.change(screen.getByLabelText("Your main channel (link)"), { target: { value: "https://youtube.com/@jane" } });
    fireEvent.change(screen.getByLabelText("About how many followers?"), { target: { value: "30,000" } });
    fireEvent.change(screen.getByLabelText("Your kids' ages or grades"), { target: { value: "K and 3rd" } });
    fireEvent.change(screen.getByLabelText("How would you share Eden's Table?"), { target: { value: "Weekly videos." } });
  };

  it("marks the seven needed answers required and the two others optional", () => {
    render(<AffiliateApplyForm />);
    for (const l of ["First name", "Last name", "Email", "Your main channel (link)", "About how many followers?", "Your kids' ages or grades", "How would you share Eden's Table?"]) {
      expect(screen.getByLabelText(l)).toBeRequired();
    }
    expect(screen.getByLabelText("Other links (optional)")).not.toBeRequired();
    expect(screen.getByLabelText("Anything about your faith you'd like us to know? (optional)")).not.toBeRequired();
  });

  it("thanks her only after the row is saved", async () => {
    invoke.mockResolvedValue({ data: { success: true }, error: null });
    render(<AffiliateApplyForm />);
    fill();
    fireEvent.click(screen.getByRole("button", { name: "Send my application" }));
    expect(await screen.findByText("Thank you!")).toBeInTheDocument();
    expect(document.activeElement).toBe(screen.getByRole("status"));
    expect(metaTrack).not.toHaveBeenCalled();
    expect(invoke).toHaveBeenCalledTimes(1);
    const [fn, opts] = invoke.mock.calls[0] as [string, { body: Record<string, unknown> }];
    expect(fn).toBe("submit-partner-inquiry");
    expect(opts.body).toMatchObject({ inquiryType: "creator", sourcePage: "affiliates", name: "Jane Doe", audienceSize: "30,000" });
  });

  it("a refused application (the function's 429 / 400) shows the server's own line and no thank-you", async () => {
    const LIMIT = "We have received several forms from you in the last few minutes. Please wait a few minutes and try again, or email us at hello@edeninstitute.health.";
    const refusal = (status: number, error: string) =>
      new FunctionsHttpError(new Response(JSON.stringify({ error }), { status, headers: { "Content-Type": "application/json" } }));
    for (const [status, line] of [[429, LIMIT], [400, "Please enter a valid email address"]] as const) {
      cleanup();
      invoke.mockReset();
      invoke.mockResolvedValue({ data: null, error: refusal(status, line) });
      render(<AffiliateApplyForm />);
      fill();
      fireEvent.click(screen.getByRole("button", { name: "Send my application" }));
      await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(line));
      expect(screen.queryByText("Thank you!")).toBeNull();
    }
  });

  it("a blank form is not sent", () => {
    render(<AffiliateApplyForm />);
    fireEvent.click(screen.getByRole("button", { name: "Send my application" }));
    expect(invoke).not.toHaveBeenCalled();
  });
});

describe("the /affiliates page", () => {
  it("states the offer in Camila's words, with 15% at 25,000+ followers", () => {
    const text = TEMPLATE.replace(/\{AFFILIATE_BIG_CREATOR_FOLLOWERS\}/g, "25,000").replace(/\s+/g, " ");
    expect(text).toContain("A code in your name that gives your followers 10% off.");
    // AFF's exact wording (12/17 16:46); "paid monthly" = scripts/affiliate_payouts.py "Paid monthly, by hand".
    expect(text).toContain("You earn 10% of every sale made with it (15% if you have 25,000 or more followers), paid monthly.");
    expect(text).toContain("we'll send your free weeks and set up your code.");
    expect(text).toContain("Three full weeks of each band, free, so you can try it with your kids first.");
    expect(text).toContain("An honest review, marked as gifted.");
    expect(text).toContain("When you share your code, just let people know you earn from it.");
    expect(PAGE).toContain('const AFFILIATE_BIG_CREATOR_FOLLOWERS = "25,000";');
  });

  it("has no em dashes in what a visitor reads, and mounts the form client-only", () => {
    expect(TEMPLATE.replace(/<!--[\s\S]*?-->/g, "")).not.toContain("—");
    expect(TEMPLATE).toContain('<AffiliateApplyForm client:only="react" />');
  });

  it("the privacy policy names what this form collects, faith included", () => {
    const privacy = readFileSync(join(ROOT, "web", "pages", "privacy.astro"), "utf8");
    expect(privacy).toContain("If you apply to be an affiliate or ask about partnering with us");
    expect(privacy).toContain("the question about your faith is optional");
  });

  it("is listed in the sitemap", () => {
    expect(STATIC_PATHS).toContain("/affiliates");
  });
});
