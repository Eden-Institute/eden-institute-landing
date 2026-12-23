// /mothers-club (2026-12-22): what the form sends and what a mom sees after it.
import { readFileSync } from "node:fs";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import MothersClubForm from "../../web/components/islands/MothersClubForm";
import { CLUB_COPY as C } from "../../web/lib/mothersClubCopy";

function serve(open: boolean, claim: [number, unknown] = [200, { ok: true }]) {
  const f = vi.fn((_u: string, init?: RequestInit) => {
    const [status, body] = init?.method === "POST" ? claim : [200, { open }];
    return Promise.resolve(new Response(JSON.stringify(body), { status: status as number }));
  });
  vi.stubGlobal("fetch", f);
  return f;
}
function fill() {
  fireEvent.change(screen.getByLabelText(C.first), { target: { value: "Sarah" } });
  fireEvent.change(screen.getByLabelText(C.email), { target: { value: "sarah@example.com" } });
  fireEvent.click(screen.getByLabelText(C.seedlings));
  fireEvent.click(screen.getByText(C.button));
}
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("/mothers-club", () => {
  it("sends her name, email and band, then says it is on its way", async () => {
    const f = serve(true);
    render(<MothersClubForm />);
    expect(screen.getByText(C.list)).toBeTruthy(); // she is told she joins the list, next to the button
    fill();
    expect(await screen.findByText(C.doneTitle)).toBeTruthy();
    const post = f.mock.calls.find(([, i]) => i?.method === "POST")!;
    expect(JSON.parse(String(post[1]!.body))).toMatchObject({ first_name: "Sarah", email: "sarah@example.com", band: "seedlings", website: "" });
  });
  it("all claimed: before she types, or while she was typing", async () => {
    serve(false);
    render(<MothersClubForm />);
    expect(await screen.findByText(C.fullTitle)).toBeTruthy();
    expect(screen.getByText(C.fullButton).getAttribute("href")).toBe("/freebies");
    cleanup();
    serve(true, [200, { full: true }]);
    render(<MothersClubForm />);
    fill();
    expect(await screen.findByText(C.fullTitle)).toBeTruthy();
    expect(document.activeElement?.getAttribute("role")).toBe("status");
  });
  it("an error is shown and her answers stay", async () => {
    serve(true, [400, { message: "Please check your email address." }]);
    render(<MothersClubForm />);
    fill();
    expect(await screen.findByText("Please check your email address.")).toBeTruthy();
    expect((screen.getByLabelText(C.first) as HTMLInputElement).value).toBe("Sarah");
  });
  it("the page is hidden from search, and the words keep the house rules", () => {
    expect(readFileSync("web/pages/mothers-club.astro", "utf8")).toContain("noindex={true}");
    expect(JSON.stringify(C)).not.toContain("\u2014");
  });
});
