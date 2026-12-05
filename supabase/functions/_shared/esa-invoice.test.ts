// deno test supabase/functions/_shared/esa-invoice.test.ts
// No permissions needed: pdf-lib is a pinned remote module (deno.lock), and module fetching is not gated by --allow-net.
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  addDays,
  CHOICE_SKU,
  choiceUnitCents,
  EXTRA_SET_CENTS,
  PRODUCTS,
  centralDate,
  feeFor,
  feeSentence,
  forbiddenInFamilyText,
  forbiddenOnInvoice,
  parseSubmission,
  planInvoices,
  secondDate,
  STATE_RULES,
} from "./esa-invoice.ts";
import { renderInvoicePdf } from "./esa-invoice-pdf.ts";
import { ESA_CHOICES, ESA_STATE_OPTIONS, esaChoiceCents, esaFeeCents, esaFeeSentence } from "../../../web/lib/esaInvoice.ts";

const addr = { line1: "123 Main St", line2: "", city: "Mesa", region: "AZ", zip: "85201" };
const base = (over: Record<string, unknown> = {}) => ({
  state: "AZ",
  parentName: "Jane Doe",
  email: "Jane@Example.com",
  address: addr,
  students: [{ first: "Sam", last: "Doe", choice: "set" }],
  ...over,
});

Deno.test("Arizona fee matches the founder-approved template totals", () => {
  // ESA_Invoice_Templates notes: set $5.33 / $266.33, notebook $0.82 / $40.81, set+notebook $6.14.
  assertEquals(feeFor(26100, STATE_RULES.AZ.feeRate), 533);
  assertEquals(feeFor(3999, STATE_RULES.AZ.feeRate), 82);
  assertEquals(feeFor(30099, STATE_RULES.AZ.feeRate), 614);
  assertEquals(feeFor(26100, STATE_RULES.AR.feeRate), 0);
});

Deno.test("one invoice per student, with per-state totals", () => {
  const p = parseSubmission(base({ students: [{ first: "Sam", last: "Doe", choice: "set" }, { first: "Ava", last: "Doe", choice: "notebook" }] }));
  assert(p.ok);
  const plans = planInvoices(p.value);
  assertEquals(plans.length, 2);
  assertEquals(plans[0].totalCents, 26633);
  assertEquals(plans[1].totalCents, 4081);
  assertEquals(plans[0].email, "jane@example.com");
  assertEquals(plans[1].studentName, "Ava Doe");
});

Deno.test("Starter is Alabama only, and a Starter-only order needs no address", () => {
  assertEquals(parseSubmission(base({ students: [{ first: "Sam", last: "Doe", choice: "starter" }] })).ok, false);
  const al = parseSubmission(base({ state: "AL", address: null, students: [{ first: "Sam", last: "Doe", choice: "starter" }] }));
  assert(al.ok);
  const [plan] = planInvoices(al.value);
  assertEquals(plan.totalCents, 3900);
  assert(plan.shipTo.startsWith("Digital download"));
  assertEquals(secondDate(plan, "2026-09-20"), "2026-09-20");
});

Deno.test("New Hampshire ships only to New Hampshire", () => {
  const bad = parseSubmission(base({ state: "NH" }));
  assertEquals(bad.ok, false);
  const good = parseSubmission(base({ state: "NH", address: { ...addr, city: "Concord", region: "NH", zip: "03301" } }));
  assert(good.ok);
});

Deno.test("phone is optional, and when given it must pass Lulu's shape", () => {
  const blank = parseSubmission(base());
  assert(blank.ok);
  assertEquals(blank.value.phone, "");
  const good = parseSubmission(base({ phone: "(480) 555-0134" }));
  assert(good.ok);
  assertEquals(good.value.phone, "(480) 555-0134");
  assertEquals(parseSubmission(base({ phone: "call me" })).ok, false);
});

Deno.test("validation catches the obvious mistakes", () => {
  assertEquals(parseSubmission(base({ parentName: "Jane" })).ok, false);
  assertEquals(parseSubmission(base({ email: "nope" })).ok, false);
  assertEquals(parseSubmission(base({ students: [] })).ok, false);
  assertEquals(parseSubmission(base({ address: { ...addr, zip: "123" } })).ok, false);
  assertEquals(parseSubmission(base({ state: "UT" })).ok, false);
});

Deno.test("dates: Central date and +21 days for printed books", () => {
  assertEquals(centralDate(new Date("2026-09-15T03:30:00Z")), "2026-09-14"); // 22:30 CDT
  assertEquals(addDays("2026-12-20", 21), "2027-01-10");
  const p = parseSubmission(base({ state: "AR", address: { ...addr, region: "AR", city: "Little Rock", zip: "72201" } }));
  assert(p.ok);
  assertEquals(secondDate(planInvoices(p.value)[0], "2026-09-14"), "2026-10-05");
});

Deno.test("wording guard", () => {
  assertEquals(forbiddenOnInvoice("AL", "Payment: ClassWallet").length, 1);
  assertEquals(forbiddenOnInvoice("AZ", "Payment: ClassWallet, Pay Vendor").length, 0);
  assertEquals(forbiddenOnInvoice("AR", "store credit").length, 1);
});

Deno.test("Alabama wording ban covers family-typed fields, and only in Alabama", async () => {
  assertEquals(forbiddenInFamilyText("AL", "Jane Classwallet").length, 1);
  assertEquals(forbiddenInFamilyText("AL", "Sam Choose  Act").length, 1);
  assertEquals(forbiddenInFamilyText("AZ", "Jane Classwallet").length, 0);
  // A real surname is never rejected by the static-only credit/coupon rule.
  assertEquals(forbiddenInFamilyText("AL", "Sam Credit").length, 0);

  const p = parseSubmission(base({ state: "AL", address: { ...addr, region: "AL" }, students: [{ first: "Sam", last: "ClassWallet", choice: "set" }] }));
  assert(p.ok);
  const [plan] = planInvoices(p.value);
  let threw = false;
  try {
    await renderInvoicePdf(plan, "ET-AL-2026-003", "2026-09-14");
  } catch (e) {
    threw = e instanceof Error && e.message.includes("family-supplied field");
  }
  assert(threw, "an Alabama invoice naming ClassWallet in a family field must not render");
});

for (const code of ["AZ", "AR", "AL", "NH"] as const) {
  Deno.test(`renders a one-page ${code} invoice with the right lines`, async () => {
    const region = code === "NH" ? "NH" : code;
    const p = parseSubmission(base({ state: code, address: { ...addr, region, zip: code === "NH" ? "03301" : "85201" } }));
    assert(p.ok);
    const [plan] = planInvoices(p.value);
    const out = await renderInvoicePdf(plan, `ET-${code}-2026-001`, "2026-09-14");
    assert(out.bytes.length > 1000 && out.bytes.length < 60000, `size ${out.bytes.length}`);
    assert(out.text.includes(`ET-${code}-2026-001`));
    assert(out.text.includes("09/14/2026"));
    if (code === "AL") {
      assert(!/choose|classwallet/i.test(out.text), "Alabama invoice must not name the program or ClassWallet");
      assert(out.text.includes("Date(s) of service: 10/05/2026"));
    }
    if (code === "AZ") {
      assert(out.text.includes("$266.33") && out.text.includes("$5.33"));
      // The PDF wraps lines, so compare with whitespace collapsed.
      assert(out.text.replace(/\s+/g, " ").includes("ClassWallet deducts 2%, so this invoice adds 2.0408% to cover it."), out.text);
    }
    if (code === "AR") assert(out.text.includes("Expected ship date: 10/05/2026"));
    if (code === "NH") assert(out.text.includes("Amount due for this student (per pupil)"));
    // Set ESA_INVOICE_SAMPLES=<dir> (and --allow-env --allow-write) to save the PDFs for a visual check.
    const canEnv = Deno.permissions.querySync({ name: "env", variable: "ESA_INVOICE_SAMPLES" }).state === "granted";
    const dir = canEnv ? Deno.env.get("ESA_INVOICE_SAMPLES") : undefined;
    if (dir) await Deno.writeFile(`${dir}/${code}.pdf`, out.bytes);
  });
}

// 2026-12-05: South Carolina ESTF (provider guide p.6 fields; the invoice names the program, Camila's pick).
Deno.test("renders a one-page SC invoice: program named, Parent, Date of service, no fee, no Starter", async () => {
  const scAddr = { line1: "1 Main St", line2: "", city: "Columbia", region: "SC", zip: "29201" };
  const p = parseSubmission(base({ state: "SC", address: scAddr }));
  assert(p.ok);
  const [plan] = planInvoices(p.value);
  assertEquals([plan.feeCents, plan.totalCents], [0, 26100]);
  const out = await renderInvoicePdf(plan, "ET-SC-2026-001", "2026-12-07");
  assert(out.bytes.length > 1000 && out.bytes.length < 60000, `size ${out.bytes.length}`);
  const t = out.text.replace(/\s+/g, " ");
  for (const want of ["ET-SC-2026-001", "12/07/2026", "Program: South Carolina Education Scholarship Trust Fund (ESTF)", "Payment: ClassWallet, Pay Vendor", "Date of service: 12/28/2026", "Parent", "What this payment is for", "Total amount due", "Rooted in Faith Ventures LLC"]) {
    assert(t.includes(want), `missing "${want}" in ${t}`);
  }
  assert(!/2\.0408%|deducts/i.test(t), "no fee line on SC");
  const starter = parseSubmission(base({ state: "SC", address: scAddr, students: [{ first: "Sam", last: "Doe", choice: "starter" }] }));
  assert(!starter.ok, "the Starter is Alabama-only");
  assertEquals(ESA_STATE_OPTIONS.SC.choices, STATE_RULES.SC.choices);
  assertEquals(ESA_STATE_OPTIONS.SC.feeRate, STATE_RULES.SC.feeRate);
});

Deno.test("an unencodable name does not crash the render", async () => {
  const p = parseSubmission(base({ students: [{ first: "Bảo", last: "Nguyễn", choice: "set" }] }));
  assert(p.ok);
  const out = await renderInvoicePdf(planInvoices(p.value)[0], "ET-AZ-2026-002", "2026-09-14");
  assert(out.text.includes("Student: B"));
});

Deno.test("Arizona fee: one sentence and the same numbers on the invoice and the web form", () => {
  const sentence = "ClassWallet deducts 2%, so this invoice adds 2.0408% to cover it.";
  assertEquals(STATE_RULES.AZ.feeRate, 0.020408);
  assertEquals(feeSentence(STATE_RULES.AZ.feeRate), sentence);
  assertEquals(esaFeeSentence(ESA_STATE_OPTIONS.AZ.feeRate), sentence);
  assertEquals(ESA_STATE_OPTIONS.AZ.feeRate, STATE_RULES.AZ.feeRate);
  assertEquals(26100 + esaFeeCents(26100, ESA_STATE_OPTIONS.AZ.feeRate), 26633);
  assertEquals(3999 + esaFeeCents(3999, ESA_STATE_OPTIONS.AZ.feeRate), 4081);
});

// Seedlings (grades 3-5), founder decisions 2026-09-24.
const stateAddr = (code: "AZ" | "AR" | "AL" | "NH") =>
  code === "NH" ? { ...addr, city: "Concord", region: "NH", zip: "03301" } : { ...addr, region: code };

Deno.test("Seedlings set: allowed in all four states, $261, AZ grossed up to $266.33", () => {
  const expected = { AZ: 26633, AR: 26100, AL: 26100, NH: 26100 } as const;
  for (const code of ["AZ", "AR", "AL", "NH"] as const) {
    const p = parseSubmission(base({ state: code, address: stateAddr(code), students: [{ first: "Ava", last: "Doe", choice: "sdl_set" }] }));
    assert(p.ok, code);
    const [plan] = planInvoices(p.value);
    assertEquals(plan.items[0].sku, "ET-SDL-35-004");
    assertEquals(plan.items[0].title, "Seedlings 3-5 Science Curriculum: Plant Science (Botany), 36-Week Printed Set, Bible-Based");
    assertEquals(plan.subtotalCents, 26100);
    assertEquals(plan.totalCents, expected[code], code);
    assert(plan.printed);
    assert(!plan.shipTo.startsWith("Digital download"));
  }
});

Deno.test("Seedlings Starter: Alabama only, $39, no address needed", () => {
  for (const code of ["AZ", "AR", "NH"] as const) {
    assertEquals(parseSubmission(base({ state: code, address: stateAddr(code), students: [{ first: "Ava", last: "Doe", choice: "sdl_start" }] })).ok, false, code);
  }
  const al = parseSubmission(base({ state: "AL", address: null, students: [{ first: "Ava", last: "Doe", choice: "sdl_start" }] }));
  assert(al.ok);
  assertEquals(al.value.address, null);
  const [plan] = planInvoices(al.value);
  assertEquals(plan.items[0].sku, "ET-SDL-35-003");
  assertEquals(plan.totalCents, 3900);
  assertEquals(plan.feeCents, 0);
  assert(!plan.printed);
  assert(plan.shipTo.startsWith("Digital download"));
});

Deno.test("Seedlings extra notebook: same states as the Sprouts notebook, $39.99, AZ grossed up to $40.81", () => {
  const expected = { AZ: 4081, AR: 3999, AL: 3999, NH: 3999 } as const;
  for (const code of ["AZ", "AR", "AL", "NH"] as const) {
    assertEquals(STATE_RULES[code].choices.includes("sdl_nb"), STATE_RULES[code].choices.includes("notebook"), code);
    const p = parseSubmission(base({ state: code, address: stateAddr(code), students: [{ first: "Ava", last: "Doe", choice: "sdl_nb" }] }));
    assert(p.ok, code);
    const [plan] = planInvoices(p.value);
    assertEquals(plan.items[0].sku, "ET-SDL-35-005");
    assertEquals(plan.items[0].title, "Seedlings 3-5 Science Curriculum: Plant Science (Botany), Extra Student Notebook, Bible-Based");
    assertEquals(plan.subtotalCents, 3999);
    assertEquals(plan.totalCents, expected[code], code);
    assert(plan.printed);
    assert(!plan.shipTo.startsWith("Digital download"));
  }
});

Deno.test("Seedlings: a mixed Sprouts + Seedlings family gets one invoice per student", () => {
  assertEquals(CHOICE_SKU.sdl_nb, "ET-SDL-35-005");
  const p = parseSubmission(base({ students: [{ first: "Sam", last: "Doe", choice: "set" }, { first: "Ava", last: "Doe", choice: "sdl_set" }] }));
  assert(p.ok);
  const plans = planInvoices(p.value);
  assertEquals(plans.map((x) => x.items[0].sku), ["ET-SPR-K2-004", "ET-SDL-35-004"]);
  // The second printed set on one submission is $251 (2026-11-20 price parity); AZ fee on top.
  assertEquals(plans.map((x) => x.totalCents), [26633, 25612]);
});

Deno.test("choice keys fit str(o.choice, 10), and the web form matches the server exactly", () => {
  for (const c of Object.keys(CHOICE_SKU)) assert(c.length <= 10, c);
  assertEquals(Object.keys(ESA_CHOICES).sort(), Object.keys(CHOICE_SKU).sort());
  for (const [c, sku] of Object.entries(CHOICE_SKU)) {
    const web = ESA_CHOICES[c as keyof typeof ESA_CHOICES];
    assertEquals(web.cents, PRODUCTS[sku].unitCents, c);
    assertEquals(web.printed, PRODUCTS[sku].printed, c);
  }
  for (const code of ["AZ", "AR", "AL", "NH"] as const) {
    assertEquals(ESA_STATE_OPTIONS[code].choices, STATE_RULES[code].choices, code);
    assertEquals(ESA_STATE_OPTIONS[code].feeRate, STATE_RULES[code].feeRate, code);
  }
});

Deno.test("no em dashes and no 'herbalism' in any ESA product title or description", () => {
  for (const p of Object.values(PRODUCTS)) {
    for (const t of [p.title, p.description]) {
      assert(!t.includes("—"), t);
      assert(!/herbalism/i.test(t), t);
    }
  }
});

Deno.test("price parity (2026-11-20): later printed sets on one submission are $251; notebooks and Starters unchanged", () => {
  const ar = (choices: string[]) => {
    const p = parseSubmission(base({ state: "AR", address: stateAddr("AR"), students: choices.map((choice, i) => ({ first: `Kid${"ABCDEF"[i]}`, last: "Doe", choice })) }));
    assert(p.ok, JSON.stringify(p));
    return planInvoices(p.value).map((x) => x.totalCents);
  };
  assertEquals(EXTRA_SET_CENTS, 25100);
  assertEquals(ar(["set"]), [26100]);
  assertEquals(ar(["set", "set"]), [26100, 25100]);
  assertEquals(ar(["set", "sdl_set", "set"]), [26100, 25100, 25100]);
  assertEquals(ar(["notebook", "set"]), [3999, 26100]); // the first SET is full price, wherever it sits
  assertEquals(ar(["set", "notebook", "sdl_nb", "sdl_set"]), [26100, 3999, 3999, 25100]);
  // Same as a retail cart: two sets = $249 + $249 + $12 + $2 (print-pricing.ts SHIPPING_RULES).
  assertEquals(ar(["set", "sdl_set"]).reduce((a, b) => a + b, 0), 24900 + 24900 + 1200 + 200);
  const al = parseSubmission(base({ state: "AL", address: stateAddr("AL"), students: [{ first: "Sam", last: "Doe", choice: "set" }, { first: "Ava", last: "Doe", choice: "starter" }] }));
  assert(al.ok);
  assertEquals(planInvoices(al.value).map((x) => x.totalCents), [26100, 3900]);
});

Deno.test("the web form's running total uses the same per-student price as the invoice", () => {
  const keys = Object.keys(CHOICE_SKU) as (keyof typeof CHOICE_SKU)[];
  for (const a of keys) for (const b of keys) for (const c of keys) {
    const choices = [a, b, c];
    for (let i = 0; i < 3; i++) assertEquals(esaChoiceCents(choices, i), choiceUnitCents(choices, i), `${choices.join(",")} #${i}`);
  }
});

Deno.test("ESA titles lead with science and the grade band (2026-11-20, Georgia declined 'nature study')", () => {
  for (const p of Object.values(PRODUCTS)) {
    assert(/^(Sprouts K-2|Seedlings 3-5) Science Curriculum: Plant Science \(Botany\), (36-Week Printed Set|Extra Student Notebook|9-Week Starter Unit), Bible-Based$/.test(p.title), p.title);
    assert(!/nature study/i.test(p.title), p.title);
  }
});
