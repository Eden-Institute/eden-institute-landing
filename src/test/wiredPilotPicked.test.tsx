// /wired/pilot, 2026-12-12: applying picks a new family while her group has room, and her
// quiz link goes to her INBOX: the screen never holds a pass or a link, because nobody has shown the address is hers.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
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
  it("picked: says where the link went, and shows no link or pass even if the server sent one", async () => {
    const c = await applyWith({ ok: true, picked: true, pass: "SECRETPASS" });
    expect(await screen.findByText("You're in! We just sent your Start the quiz link to sarah@example.com.")).toBeTruthy();
    expect(screen.getByText(PICKED_COPY.time)).toBeTruthy();
    expect(screen.getByText(PICKED_COPY.missing)).toBeTruthy();
    expect(c.querySelector("a")).toBeNull();
    expect(c.innerHTML).not.toContain("SECRETPASS");
    expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toContain("SECRETPASS");
    expect(screen.queryByText(pilotThanks())).toBeNull();
  });

  it("applied again within a day of her email: says it was already sent, never 'just sent'", async () => {
    await applyWith({ ok: true, picked: true, sent_earlier: true });
    expect(await screen.findByText("You're in! We already sent your Start the quiz link to sarah@example.com.")).toBeTruthy();
    expect(screen.getByText(PICKED_COPY.missingEarlier)).toBeTruthy();
    expect(screen.queryByText(/just sent/)).toBeNull();
  });

  it("not picked (no room, or the address already applied): today's thank-you", async () => {
    await applyWith({ ok: true });
    expect(await screen.findByText(pilotThanks())).toBeTruthy();
    expect(screen.queryByText(PICKED_COPY.time)).toBeNull();
  });
});
