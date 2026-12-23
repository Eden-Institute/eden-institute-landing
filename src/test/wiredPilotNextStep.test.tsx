// 2026-11-30 (approved 18:48 CT): the results page box tells a SELECTED tester whose next step is Survey 1 where
// it is; nobody else sees it (a paying family, a tester past Survey 1, the switch off, a failed call).
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const pilot = vi.fn();
vi.mock("../../web/lib/wiredApi", () => ({ pilot: (...a: unknown[]) => pilot(...a) }));

import WiredPilotNextStep from "../../web/components/islands/WiredPilotNextStep";

afterEach(() => { cleanup(); pilot.mockReset(); });

const box = () => document.querySelector("[data-wired-pilot-next-step]");

describe("WiredPilotNextStep", () => {
  it("a selected tester, Survey 1 next: the approved words with her child's nickname and a button to her tester page", async () => {
    pilot.mockResolvedValue({ status: 200, data: { selected: true, next: "ux", child: { id: "c1", nickname: "Lily" } } });
    render(<WiredPilotNextStep token="tok.en" />);
    await waitFor(() => expect(box()).not.toBeNull());
    expect(screen.getByText("Thank you for testing the quiz! Your next step is Survey 1, about 2 minutes. Finishing it unlocks Lily's Learner Blueprint.")).toBeTruthy();
    const a = screen.getByRole("link", { name: "Answer Survey 1" }) as HTMLAnchorElement;
    expect(a.getAttribute("href")).toBe("/wired/pilot?t=tok.en");
    expect(pilot).toHaveBeenCalledWith({ action: "status", token: "tok.en" });
  });

  for (const [label, res] of [
    ["a paying family (not a tester)", { status: 200, data: { selected: false } }],
    ["a tester past Survey 1", { status: 200, data: { selected: true, next: "accuracy", child: { id: "c1", nickname: "Lily" } } }],
    ["the pilot switch off", { status: 404, data: { error: "pilot_closed" } }],
    ["a one-child link for a child who is not the survey child (12/23)", { status: 200, data: { selected: true, next: "ux", survey_on_family_link: true, child: { id: "c2", nickname: "Ben" } } }],
  ] as const) {
    it(`${label}: no box`, async () => {
      pilot.mockResolvedValue(res);
      render(<WiredPilotNextStep token="tok.en" />);
      await waitFor(() => expect(pilot).toHaveBeenCalled());
      await new Promise((r) => setTimeout(r, 0));
      expect(box()).toBeNull();
    });
  }

  it("a failed call: no box, no error on the page", async () => {
    pilot.mockRejectedValue(new Error("network"));
    render(<WiredPilotNextStep token="tok.en" />);
    await waitFor(() => expect(pilot).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 0));
    expect(box()).toBeNull();
  });
});
