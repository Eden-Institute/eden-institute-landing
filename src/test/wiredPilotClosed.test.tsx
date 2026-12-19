// /wired/pilot after the public launch (Camila's tap 2026-12-16 15:28 CT in the NP chat, "Close, use that line"):
// wired-pilot answers applications_closed once WIRED_ENABLED is on, and the page shows her approved line + "Take the quiz".
// Picked testers keep their page; before the launch nothing changes.
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/trackCta", () => ({ trackCta: vi.fn() }));

import WiredPilot from "../../web/components/islands/WiredPilot";
import { PILOT_CLOSED_COPY, PILOT_RESEND_COPY } from "../../web/lib/wiredPilotCopy";
import { RESULTS_KEY } from "../../web/lib/wiredApi";

type Answer = { status: number; body: Record<string, unknown> };
function serve(answers: { status?: (token: string) => Answer; apply?: Answer; resend?: Answer }) {
  const calls: Record<string, unknown>[] = [];
  vi.stubGlobal("fetch", vi.fn((_url: string, init?: RequestInit) => {
    const b = init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : {};
    calls.push(b);
    const a = b.action === "apply" ? answers.apply! : b.action === "resend" ? answers.resend! : answers.status!(String(b.token ?? ""));
    return Promise.resolve(new Response(JSON.stringify(a.body), { status: a.status }));
  }));
  return calls;
}

function expectClosedLine(c: HTMLElement) {
  const link = screen.getByText(PILOT_CLOSED_COPY.button);
  expect(link.getAttribute("href")).toBe("/wired");
  // Never the application form: only the one lost-link email box.
  expect(c.querySelectorAll("input, select")).toHaveLength(1);
  expect(c.querySelector("#p-resend")).toBeTruthy();
  expect(c.querySelector("#p-first, #p-state")).toBeNull();
  expect(screen.queryByText("Apply to be a tester")).toBeNull();
}

beforeEach(() => { localStorage.clear(); sessionStorage.clear(); window.history.replaceState(null, "", "/wired/pilot"); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("tester sign-ups after the launch", () => {
  it("every closed-page word is in the approved snapshot (Wired_Quiz_Pilot_Pieces.md section 13), word for word", async () => {
    const { readFileSync } = await import("node:fs");
    const doc = readFileSync("docs/wired-copy/Wired_Quiz_Pilot_Pieces.md", "utf8");
    for (const line of [PILOT_CLOSED_COPY.line, PILOT_CLOSED_COPY.button, ...Object.values(PILOT_RESEND_COPY).filter((v) => v !== PILOT_RESEND_COPY.error)]) {
      expect(doc, line).toContain(line);
    }
  });

  it("the approved words, exactly", () => {
    expect(PILOT_CLOSED_COPY).toEqual({ line: "Tester spots are closed now that the quiz is open to everyone.", button: "Take the quiz", href: "/wired" });
    expect(PILOT_CLOSED_COPY.href).not.toMatch(/utm_/);
  });

  it("a visitor with no saved results sees the closed line and the button, never the form", async () => {
    serve({ status: () => ({ status: 200, body: { selected: false, applications_closed: true } }) });
    const { container } = render(<WiredPilot />);
    expect(await screen.findByText(PILOT_CLOSED_COPY.line)).toBeTruthy();
    expectClosedLine(container);
  });

  it("a mom with saved results who is NOT a picked tester sees the closed line", async () => {
    localStorage.setItem(RESULTS_KEY, "fam-token-123");
    const calls = serve({ status: (t) => (t ? { status: 200, body: { selected: false, applications_closed: true } } : { status: 401, body: {} }) });
    const { container } = render(<WiredPilot />);
    expect(await screen.findByText(PILOT_CLOSED_COPY.line)).toBeTruthy();
    expectClosedLine(container);
    expect(calls.some((c) => c.token === "fam-token-123")).toBe(true);
  });

  it("a form already open when the switch flips: the apply answer shows the closed line, not a thank-you", async () => {
    serve({ status: () => ({ status: 401, body: { error: "invalid_or_expired_link" } }), apply: { status: 200, body: { ok: true, applications_closed: true } } });
    const { container } = render(<WiredPilot />);
    await screen.findByText("Apply to be a tester");
    const put = (sel: string, value: string) => fireEvent.change(container.querySelector(sel)!, { target: { value } });
    put("#p-first", "Sarah"); put("#p-email", "sarah@example.com"); put("#p-state", "TN"); put("#p-years", "1_2");
    for (const s of Array.from(container.querySelectorAll("select"))) if (!s.value) fireEvent.change(s, { target: { value: (s as HTMLSelectElement).options[1].value } });
    for (const i of Array.from(container.querySelectorAll<HTMLInputElement>("fieldset input"))) if (i.type !== "checkbox" && !i.value) fireEvent.change(i, { target: { value: "Lily" } });
    fireEvent.click(container.querySelector('input[type="checkbox"]')!);
    fireEvent.click(screen.getByText("Apply to be a tester"));
    expect(await screen.findByText(PILOT_CLOSED_COPY.line)).toBeTruthy();
    expectClosedLine(container);
  });

  it("a picked tester who lost her link asks again: posts only her email; the done line never says whether she is a tester", async () => {
    const calls = serve({ status: () => ({ status: 200, body: { selected: false, applications_closed: true } }), resend: { status: 200, body: { ok: true } } });
    const { container } = render(<WiredPilot />);
    await screen.findByText(PILOT_RESEND_COPY.ask);
    fireEvent.change(container.querySelector("#p-resend")!, { target: { value: " Sarah@Example.com " } });
    fireEvent.click(screen.getByText(PILOT_RESEND_COPY.button));
    expect(await screen.findByText(PILOT_RESEND_COPY.done)).toBeTruthy();
    const sent = calls.find((c) => c.action === "resend")!;
    expect(sent.action).toBe("resend");
    expect(String(sent.email).trim()).toBe("Sarah@Example.com"); // the server trims + lower-cases (cleanPilotEmail)
    expect(Object.keys(sent).filter((k) => !["action", "email", "pass", "preview"].includes(k))).toEqual([]);
    expect(PILOT_RESEND_COPY.done).toMatch(/^If you're one of our testers/);
  });

  it("the lost-link box: a refused send shows the error and keeps the box", async () => {
    serve({ status: () => ({ status: 200, body: { selected: false, applications_closed: true } }), resend: { status: 502, body: { error: "try_again" } } });
    const { container } = render(<WiredPilot />);
    await screen.findByText(PILOT_RESEND_COPY.ask);
    fireEvent.change(container.querySelector("#p-resend")!, { target: { value: "sarah@example.com" } });
    fireEvent.click(screen.getByText(PILOT_RESEND_COPY.button));
    expect(await screen.findByText(PILOT_RESEND_COPY.error)).toBeTruthy();
    expect(container.querySelector("#p-resend")).toBeTruthy();
  });

  it("before the launch (no applications_closed): the form shows exactly as today", async () => {
    serve({ status: () => ({ status: 401, body: { error: "invalid_or_expired_link" } }) });
    render(<WiredPilot />);
    expect(await screen.findByText("Apply to be a tester")).toBeTruthy();
    expect(screen.queryByText(PILOT_CLOSED_COPY.line)).toBeNull();
  });
});
