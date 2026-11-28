// web/lib/onlineYearTesting.ts
//
// Testing switches for the Online Year pages (2026-11-28, Camila's "Free sandbox" tap). Nothing here does anything
// for a normal visitor: both values live only in the tester's own browser.
//   - localStorage "eden_e2e_token" (the existing E2E test switch, memory r_e2e_test_switch): checkout goes to
//     create-checkout-e2e = Stripe TEST mode, fake card 4242 4242 4242 4242, bought as the founder address.
//   - sessionStorage "eden_oy_preview" (set by /online-year/sign-in#preview=<key>): opens the Online Year endpoints
//     while they are dark. Not needed once ONLINE_YEAR_ENABLED is on.

const E2E_KEY = "eden_e2e_token";
const PREVIEW_KEY = "eden_oy_preview";

function read(store: () => Storage, key: string): string | null {
  try {
    return store().getItem(key);
  } catch {
    return null;
  }
}

/** { "x-online-year-preview": key } while a preview key is set in this tab, else null. */
export function onlineYearPreviewHeader(): Record<string, string> | null {
  const p = typeof window === "undefined" ? null : read(() => window.sessionStorage, PREVIEW_KEY);
  return p && /^[A-Za-z0-9_-]{24,}$/.test(p) ? { "x-online-year-preview": p } : null;
}

/** Which checkout to call and the headers it needs, from this browser's test switches. */
export function onlineYearTestHeaders(): { e2e: boolean; headers: Record<string, string> } {
  const token = typeof window === "undefined" ? null : read(() => window.localStorage, E2E_KEY);
  return {
    e2e: !!token,
    headers: { ...(token ? { "x-eden-e2e": token } : {}), ...(onlineYearPreviewHeader() ?? {}) },
  };
}
