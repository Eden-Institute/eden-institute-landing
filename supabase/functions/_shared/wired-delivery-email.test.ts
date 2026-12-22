import { assert, assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { buildDeliveryEmail } from "./wired-delivery-email.ts";

Deno.test("Blueprint delivery: approved subject, greeting, button with its own UTM, address, no unsubscribe", () => {
  const m = buildDeliveryEmail("blueprint", { firstName: "Sarah", nickname: "Lily", resultsToken: "tok.en" });
  assertEquals(m.subject, "Lily's Learner Blueprint");
  assertStringIncludes(m.html, "Hi Sarah,");
  assertStringIncludes(m.html, "Thank you! Lily&#39;s Learner Blueprint is attached.".replace("&#39;", "'"));
  // Her private link (2026-11-21, PR #829): the signed results token, then the copy's own tags.
  assertEquals(m.buttonUrl, "https://edeninstitute.health/wired/results?t=tok.en&utm_source=email&utm_medium=email&utm_campaign=learner_quiz&utm_content=blueprint_delivery");
  assertStringIncludes(m.html, "Invite someone who knows Lily");
  // The address is broken up with zero-width spaces so mail apps don't auto-link it; the text reads the same.
  assertStringIncludes(m.html.replace(/&#8203;/g, ""), "303 Holly Cir, Unit 3262, Clarksville, TN 37043");
  assertStringIncludes(m.text, "303 Holly Cir, Unit 3262, Clarksville, TN 37043");
  // Footer ink is the light cream (WCAG AA on the forest band), never the old grey.
  assert(m.html.includes("color:#E8E3DA") && !m.html.includes("color:#6B6560;text-align:center;\">You"));
  assertStringIncludes(m.html, "You&#39;re getting this because of your Wired quiz order.".replace("&#39;", "'"));
  assert(!m.html.includes("Unsubscribe"));
  assertStringIncludes(m.text, "Delete my quiz data: https://edeninstitute.health/wired/delete?utm_source=email&utm_medium=nurture&utm_campaign=learner_quiz");
  assertStringIncludes(m.html, "https://edeninstitute.health/wired/delete"); // W9: the approved Delete my quiz data link
  assert(!m.html.includes("[button]") && !m.text.includes("[button]"));
});

Deno.test("Family Map delivery: the one-quick-step lines go when she already answered", () => {
  const a = buildDeliveryEmail("family_map", { firstName: null, hasOwnAnswers: false, resultsToken: "tok" });
  assertEquals(a.subject, "Your Family Learning Map");
  assertStringIncludes(a.html, "Hi,");
  assertStringIncludes(a.html, "One quick step:");
  assertStringIncludes(a.html, "Answer my questions");
  const b = buildDeliveryEmail("family_map", { firstName: "Sarah", hasOwnAnswers: true });
  assert(!b.html.includes("One quick step:"));
  assert(!b.html.includes("Answer my questions"));
  assertStringIncludes(b.html, "Thank you! Your Family Learning Map is attached, with a full Blueprint for each child.");
  assertEquals(b.buttonUrl, null); // no button, so no link (and no token needed)
});

// 2026-12-12 (tester Mindy): the Invite button opens ON the invite form for that child; the Family Map button is unchanged.
Deno.test("the Blueprint button carries #invite=<child id> after its UTM tags; the Family Map button does not", () => {
  const id = "16fec4af-173d-4ddd-aadb-65d9add54a62";
  const b = buildDeliveryEmail("blueprint", { firstName: "Mindy", nickname: "Violet", resultsToken: "tok", pilot: true, childId: id });
  assert(b.buttonUrl!.endsWith(`utm_content=blueprint_delivery#invite=${id}`), b.buttonUrl!);
  assertStringIncludes(b.html, `#invite=${id}"`);
  assertStringIncludes(b.text, `#invite=${id}`);
  const m = buildDeliveryEmail("family_map", { firstName: "Mindy", resultsToken: "tok", pilot: true, childId: id });
  assert(!m.buttonUrl!.includes("#"));
});
