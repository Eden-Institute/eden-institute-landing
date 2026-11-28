import { afterEach, describe, expect, it } from "vitest";
import { onlineYearPreviewHeader, onlineYearTestHeaders } from "../../web/lib/onlineYearTesting";

describe("Online Year test switches (sandbox, 2026-11-28)", () => {
  afterEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });
  it("a normal visitor gets the live checkout and no extra headers", () => {
    expect(onlineYearTestHeaders()).toEqual({ e2e: false, headers: {} });
    expect(onlineYearPreviewHeader()).toBeNull();
  });
  it("the E2E switch sends checkout to the sandbox with its token", () => {
    localStorage.setItem("eden_e2e_token", "tok123");
    expect(onlineYearTestHeaders()).toEqual({ e2e: true, headers: { "x-eden-e2e": "tok123" } });
  });
  it("a preview key in this tab rides along while the Online Year is dark; a malformed one is ignored", () => {
    sessionStorage.setItem("eden_oy_preview", "p".repeat(30));
    expect(onlineYearPreviewHeader()).toEqual({ "x-online-year-preview": "p".repeat(30) });
    expect(onlineYearTestHeaders().headers).toEqual({ "x-online-year-preview": "p".repeat(30) });
    sessionStorage.setItem("eden_oy_preview", "short");
    expect(onlineYearPreviewHeader()).toBeNull();
  });
});
