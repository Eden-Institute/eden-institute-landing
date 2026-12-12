// /wired/pilot, 2026-12-12: applying picks a new family while her group has room, and the thank-you screen starts the
// quiz with HER pass after the #. No pass from the server = today's thank-you, unchanged.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/trackCta", () => ({ trackCta: vi.fn() }));

import WiredPilot from "../../web/components/islands/WiredPilot";
import { PICKED_COPY, pilotThanks } from "../../web/lib/wiredPilotCopy";

async function applyWith(answer: Record<string, unknown>) {
  vi.stubGlobal("fetch", vi.fn((_url: string, init?: RequestInit) => {
    const b = init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : {};
    return Promise.resolve(b.action === "apply"
      ? new Response(JSON.stringify(answer), { status: 200 })
      : new Response(JSON.stringify({ error: "invalid_or_expired_link" }), { status: 401 }));
  }));
  window.history.replaceState(null, "", "/wired/pilot");
  const { container } = render(<WiredPilot />);
  await screen.findByText("Apply to be a tester");
  const put = (sel: string, value: string) => fireEvent.change(container.querySelector(sel)!, { target: { value } });
  put("#p-first", "Sarah"); put("#p-email", "sarah@example.com"); put("#p-state", "TN"); put("#p-years", "1_2");
  for (const s of Array.from(container.querySelectorAll("select"))) if (!s.value) fireEvent.change(s, { target: { value: (s as HTMLSelectElement).options[1].value } });
  for (const i of Array.from(container.querySelectorAll<HTMLInputElement>("fieldset input"))) if (i.type !== "checkbox" && !i.value) fireEvent.change(i, { target: { value: "Lily" } });
  fireEvent.click(container.querySelector('input[type="checkbox"]')!);
  fireEvent.click(screen.getByText("Apply to be a tester"));
  return container;
}

beforeEach(() => { localStorage.clear(); sessionStorage.clear(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("after she applies", () => {
  it("picked: the approved words and Start the quiz with her pass", async () => {
    const c = await applyWith({ ok: true, picked: true, pass: "abc.def+/=" });
    expect(await screen.findByText(PICKED_COPY.line)).toBeTruthy();
    expect(screen.getByText(PICKED_COPY.time)).toBeTruthy();
    const a = c.querySelector('a[data-cta="wired-pilot-start"]')!;
    expect(a.textContent).toBe("Start the quiz");
    expect(a.getAttribute("href")).toBe("/wired#pilot=abc.def%2B%2F%3D");
    expect(screen.queryByText(pilotThanks())).toBeNull();
  });

  it("not picked (no room, or the address already applied): today's thank-you, no button", async () => {
    const c = await applyWith({ ok: true });
    expect(await screen.findByText(pilotThanks())).toBeTruthy();
    expect(c.querySelector('[data-cta="wired-pilot-start"]')).toBeNull();
  });

  it("the words are the approved You're in email's", () => {
    const md = readFileSync("docs/wired-copy/Wired_Quiz_Pilot_Pieces.md", "utf8");
    expect(md).toContain(PICKED_COPY.line);
  });
});
