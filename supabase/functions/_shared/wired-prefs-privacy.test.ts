import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { keptPrefs } from "./wired-prefs-privacy.ts";

const base = { withinBudget: true, christianOnly: false };

Deno.test("state kept while the ESA box is ticked", () => {
  const k = keptPrefs({ ...base, esaOnly: true, state: "AZ" }, "AZ");
  assertEquals(k.state, "AZ");
  assertEquals(k.filters.state, "AZ");
});

Deno.test("state dropped from BOTH columns once the ESA box is unticked", () => {
  const k = keptPrefs({ ...base, esaOnly: false, state: "AZ" }, "AZ");
  assertEquals(k.state, null);
  assertEquals(k.filters.state, null);
  assertEquals(k.filters.withinBudget, true);
});

Deno.test("no state given: nothing kept", () => {
  assertEquals(keptPrefs({ ...base, esaOnly: false, state: null }, null), { filters: { ...base, esaOnly: false, state: null }, state: null });
});
