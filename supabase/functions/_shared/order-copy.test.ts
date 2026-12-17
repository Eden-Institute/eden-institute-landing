// The second address on a scholarship-program order (order-copy.ts): who may set it, who gets
// copied, and that the copy can never cost the family their email.
import { assert, assertEquals, assertStringIncludes } from "https://deno.land/std@0.224.0/assert/mod.ts"
import { E2E_PROGRAM_COPY_TO, ESA_CART_COPY_TO, applyFamilyName, copyEmailFor, isProgramCart, esaCartMetadata, normalizeCopyEmail, parseEsaCart, sendWithCopy } from "./order-copy.ts"
import { dispatchTransitionMessages, sendPartialRefundEmail, sendPrintCancelledEmail } from "./order-messages.ts"
import { onlineYearReceipt, runOnlineYearCron, sendOnlineYearOrderEmails } from "./online-year-email-send.ts"
import { receiptBalances } from "./receipt.ts"
import type { OrderRow } from "./order-db.ts"

const FAMILY = "mom@example.com"
// West Virginia's pinned copy address (Hope's email of 2026-12-16). Typed out on purpose, not read
// from ESA_CART_COPY_TO, so a changed pin fails here.
const PROGRAM = "wvorders@studentfirsttech.com"
const body = { esa_cart: "WV", email: FAMILY, copy_email: PROGRAM, family_name: " Jane  Doe " }
const meta = { esa_cart: "WV", copy_email: PROGRAM, family_name: "Jane Doe" }

Deno.test("an ordinary checkout is untouched, even if it sends a copy_email", () => {
  assertEquals(parseEsaCart({ email: FAMILY }).kind, "none")
  assertEquals(parseEsaCart(null).kind, "none")
  assertEquals(esaCartMetadata({ email: FAMILY, copy_email: PROGRAM }), {})
})

// Regression 2026-12-17 (L2): a TEST purchase on the West Virginia cart (create-checkout-e2e stamps
// e2e_test) must never email Hope's real order desk. The copy goes to our own plus-tagged inbox,
// on every email (they all read copyEmailFor), whatever the order says its copy address is.
Deno.test("a test (e2e_test) program order copies our own inbox, never the program's real desk", () => {
  const testMeta = { ...meta, e2e_test: "true" }
  assertEquals(copyEmailFor({ customer_email: "hello@edeninstitute.health", raw: { metadata: testMeta } }), E2E_PROGRAM_COPY_TO)
  assertEquals(copyEmailFor({ customer_email: FAMILY, raw: { metadata: { ...testMeta, copy_email: "x@else.example" } } }), E2E_PROGRAM_COPY_TO)
  assert(E2E_PROGRAM_COPY_TO.endsWith("@edeninstitute.health"))
  // A real order is unchanged: the program's desk, as pinned.
  assertEquals(copyEmailFor({ customer_email: FAMILY, raw: { metadata: meta } }), PROGRAM)
  // Only the exact stamp counts; an ordinary (non-program) test order still gets no copy.
  assertEquals(copyEmailFor({ customer_email: FAMILY, raw: { metadata: { ...meta, e2e_test: "false" } } }), PROGRAM)
  assertEquals(copyEmailFor({ customer_email: FAMILY, raw: { metadata: { e2e_test: "true" } } }), null)
})

const code = (b: Record<string, unknown>) => { const p = parseEsaCart(b); return p.kind === "refuse" ? p.code : p.kind }

Deno.test("a program cart needs a good family address, a name, and a known cart", () => {
  assertEquals(esaCartMetadata(body), meta)
  assertEquals(code({ ...body, esa_cart: "ZZ" }), "ESA_CART_UNKNOWN")
  assertEquals(code({ ...body, esa_cart: "constructor" }), "ESA_CART_UNKNOWN")
  assertEquals(code({ ...body, email: "" }), "ESA_FAMILY_EMAIL")
  for (const bad of ["", " ", "x", "<b>Jane</b>", "12", "a".repeat(121)]) assertEquals(code({ ...body, family_name: bad }), "ESA_FAMILY_NAME", bad)
})

Deno.test("West Virginia's copy address is pinned: the request cannot choose or drop it", () => {
  assertEquals(ESA_CART_COPY_TO.WV, PROGRAM)
  for (const sent of ["someone@else.example", "  Orders@Program.Example ", "", undefined, null, 5, "a@b.co,c@d.co", FAMILY]) {
    assertEquals(esaCartMetadata({ ...body, copy_email: sent }), meta, String(sent))
  }
  assertEquals(copyEmailFor({ customer_email: FAMILY, raw: { metadata: esaCartMetadata({ ...body, copy_email: "someone@else.example" }) } }), PROGRAM)
})

Deno.test("a family email equal to the pinned program address is refused", () => {
  assertEquals(code({ ...body, email: PROGRAM }), "ESA_SAME_EMAIL")
  assertEquals(code({ ...body, email: "  WVOrders@StudentFirstTech.com " }), "ESA_SAME_EMAIL")
  assertEquals(code({ ...body, email: PROGRAM, copy_email: "someone@else.example" }), "ESA_SAME_EMAIL")
})

Deno.test("one plain address only: no lists, names or header tricks", () => {
  for (const bad of ["a@b.co,c@d.co", "a@b.co;c@d.co", "Name <a@b.co>", "a@b.co\nbcc: c@d.co", "a b@c.co", "a@b", 5, null]) {
    assertEquals(normalizeCopyEmail(bad), null, String(bad))
  }
})

Deno.test("copyEmailFor reads only a program-cart order", () => {
  assertEquals(copyEmailFor({ customer_email: FAMILY, raw: { metadata: meta } }), PROGRAM)
  assertEquals(copyEmailFor({ customer_email: FAMILY, raw: { metadata: { copy_email: PROGRAM } } }), null)
  assertEquals(copyEmailFor({ customer_email: PROGRAM, raw: { metadata: meta } }), null)
  assertEquals(copyEmailFor({ customer_email: FAMILY, raw: null }), null)
  assertEquals(copyEmailFor(null), null)
})

Deno.test("the parent, not the program's staff paying by card, is named on a program order", () => {
  const paid = { metadata: meta, customer_details: { name: "Program Staff", email: FAMILY, address: { country: "US" } } }
  assertEquals(applyFamilyName(paid), true)
  assertEquals(paid.customer_details, { name: "Jane Doe", email: FAMILY, address: { country: "US" } })
  const ordinary = { metadata: { family_name: "Someone Else" }, customer_details: { name: "Mary Smith" } }
  assertEquals(applyFamilyName(ordinary), false)
  assertEquals(ordinary.customer_details.name, "Mary Smith")
})

Deno.test("a refused copy is sent again to the family alone; other failures are not", async () => {
  const seen: (string | null)[] = []
  const post = (statuses: number[]) => (cc: string | null) => { seen.push(cc); return Promise.resolve(new Response("{}", { status: statuses.shift()! })) }
  assertEquals((await sendWithCopy(PROGRAM, post([422, 200]), "t")).status, 200)
  assertEquals(seen, [PROGRAM, null])
  seen.length = 0
  assertEquals((await sendWithCopy(PROGRAM, post([500]), "t")).status, 500)
  assertEquals((await sendWithCopy(null, post([422]), "t")).status, 422)
  assertEquals(seen, [PROGRAM, null])
})

// ── The real senders ─────────────────────────────────────────────────────────

interface Sent { to: string | string[]; cc?: string[]; subject: string; key: string | null; html: string; text: string }
const MISSED = "A scholarship program did not get its copy of an order email"
async function withResend(status: (n: number) => number, run: () => Promise<unknown>): Promise<Sent[]> {
  const sent: Sent[] = []
  const realFetch = globalThis.fetch
  const had = Deno.env.get("RESEND_API_KEY")
  Deno.env.set("RESEND_API_KEY", "test")
  globalThis.fetch = ((_u: unknown, init?: RequestInit) => {
    const b = JSON.parse(String(init?.body))
    sent.push({ to: b.to, cc: b.cc, subject: b.subject, key: new Headers(init?.headers).get("idempotency-key"), html: b.html ?? "", text: b.text ?? "" })
    return Promise.resolve(new Response(JSON.stringify({ id: `re_${sent.length}` }), { status: status(sent.length) }))
  }) as typeof fetch
  try { await run() } finally {
    globalThis.fetch = realFetch
    if (had === undefined) Deno.env.delete("RESEND_API_KEY"); else Deno.env.set("RESEND_API_KEY", had)
  }
  return sent
}

/** Answers every read with `rows[table]`, and records inserts. */
// deno-lint-ignore no-explicit-any
function fakeDb(rows: Record<string, any[]>, failOn?: string): any {
  return {
    from(table: string) {
      const result = () => table === failOn
        ? { data: null, error: { message: "down" } }
        : { data: rows[table] ?? [], error: null }
      // deno-lint-ignore no-explicit-any
      const q: any = new Proxy(() => {}, {
        get(_t, p) {
          if (p === "then") return (ok: (v: unknown) => unknown) => Promise.resolve(result()).then(ok)
          if (p === "single" || p === "maybeSingle") return () => Promise.resolve({ ...result(), data: (rows[table] ?? [])[0] ?? null })
          return () => q
        },
      })
      return q
    },
  }
}

const order = (over: Partial<OrderRow> = {}): OrderRow => ({
  id: "o1", order_number: "ET-2001", customer_email: FAMILY, customer_phone: null, shipping_name: "Jane Doe",
  product_label: "Sprouts Printed Curriculum Set", lookup_key: "sprouts_print_set", amount_total_cents: 26100, currency: "usd",
  sms_consent: false, status: "shipped", is_preorder: false, raw: { metadata: meta }, ...over,
})

Deno.test("every order email copies the program, and an ordinary order copies nobody", async () => {
  for (const to of ["ready_to_fulfill", "shipped", "delivered", "refunded"] as const) {
    const db = fakeDb({})
    const a = await withResend(() => 200, () => dispatchTransitionMessages(db, order({ status: to }), to, to === "ready_to_fulfill" ? "paid" : null))
    assertEquals(a.map((m) => [m.to, m.cc]), [[FAMILY, [PROGRAM]]], to)
    const b = await withResend(() => 200, () => dispatchTransitionMessages(db, order({ status: to, raw: { metadata: {} } }), to, to === "ready_to_fulfill" ? "paid" : null))
    assertEquals(b.map((m) => [m.to, m.cc]), [[FAMILY, undefined]], to)
  }
  const notices = await withResend(() => 200, async () => {
    await sendPartialRefundEmail(fakeDb({}), order(), 1000, "evt_1")
    await sendPrintCancelledEmail(fakeDb({}), order())
  })
  assertEquals(notices.map((m) => m.cc), [[PROGRAM], [PROGRAM]])
})

const YEAR = 365 * 86_400_000
const licence = (ends: number) => ({
  id: "l1", parent_id: "p1", band: "sprouts", child_name: "Ada", kind: "first_child", starts_at: new Date(ends - YEAR).toISOString(),
  ends_at: new Date(ends).toISOString(), status: "active", order_id: "o1", renews_license_id: null, renew_notice_sent_at: null, ended_notice_sent_at: null,
})
const OY_ORDER = {
  id: "o1", order_number: "ET-2002", created_at: "2026-12-14T18:00:00Z", customer_email: FAMILY, amount_total_cents: 17800, tax_cents: 0,
  raw: {
    amount_subtotal: 17800, customer_details: { name: "Jane Doe" }, total_details: { amount_discount: 0, amount_tax: 0 },
    metadata: { ...meta, lookup_key: "online_year_cart", oy_band: "sprouts", oy_children: "2", oy_child_1: "Ada", oy_kind_1: "first_child", oy_child_2: "Ben", oy_kind_2: "sibling" },
  },
}
const oyRows = (ends: number) => ({
  online_year_licenses: [licence(ends)], online_year_parents: [{ id: "p1", email: FAMILY, first_name: "Jane" }],
  orders: [OY_ORDER],
})

Deno.test("Online Year: the ready email copies the program and carries the itemized receipt", async () => {
  const ready = await withResend(() => 200, () => sendOnlineYearOrderEmails(fakeDb(oyRows(Date.now() + YEAR)), "o1", "test"))
  assertEquals(ready.map((m) => [m.to, m.cc]), [[[FAMILY], [PROGRAM]]])
  for (const part of [ready[0].html, ready[0].text]) {
    for (const want of ["ET-2002", "Jane Doe", "Student: Ada", "Student: Ben", "$149.00", "$29.00", "$178.00", "Rooted in Faith Ventures LLC"]) assertStringIncludes(part, want)
  }
})

Deno.test("Online Year: an ordinary order's email is exactly what it was, with no copy and no receipt", async () => {
  const rows = { ...oyRows(Date.now() + YEAR), orders: [{ ...OY_ORDER, raw: { ...OY_ORDER.raw, metadata: { ...OY_ORDER.raw.metadata, esa_cart: undefined, copy_email: undefined } } }] }
  const [m] = await withResend(() => 200, () => sendOnlineYearOrderEmails(fakeDb(rows), "o1", "test"))
  assertEquals([m.to, m.cc], [[FAMILY], undefined])
  assert(!/Total paid|ET-2002/.test(m.html + m.text))
})

Deno.test("the Online Year receipt always adds up, with a discount, tax or a price that changed", () => {
  const r = onlineYearReceipt({ ...OY_ORDER, amount_total_cents: 16620, tax_cents: 600, raw: { ...OY_ORDER.raw, total_details: { amount_discount: 1780, amount_tax: 600 } } })!
  assert(receiptBalances(r)); assertEquals(r.lines.length, 2)
  const changed = onlineYearReceipt({ ...OY_ORDER, amount_total_cents: 20000 })!
  assert(receiptBalances(changed)); assertEquals(changed.lines.length, 1); assertStringIncludes(changed.lines[0].name, "Ada, Ben")
  assertEquals(onlineYearReceipt({ raw: {} }), null)
})

Deno.test("Online Year: renewal notices go to the family only", async () => {
  const now = new Date("2026-12-14T18:00:00Z")
  const ending = await withResend(() => 200, () => runOnlineYearCron(fakeDb(oyRows(now.getTime() + 5 * 86_400_000)), "test", now))
  assertEquals(ending.map((m) => [m.to, m.cc]), [[[FAMILY], undefined]])
})

Deno.test("Online Year: a failed order read, or a refused copy, still reaches the family, and Camila is told", async () => {
  const rows = oyRows(Date.now() + YEAR)
  const noRead = await withResend(() => 200, () => sendOnlineYearOrderEmails(fakeDb(rows, "orders"), "o1", "test"))
  assertEquals(noRead.map((m) => [m.subject === MISSED, m.cc]), [[true, undefined], [false, undefined]])
  const refused = await withResend((n) => (n === 1 ? 422 : 200), () => sendOnlineYearOrderEmails(fakeDb(rows), "o1", "test"))
  assertEquals(refused.map((m) => m.cc), [[PROGRAM], undefined, undefined])
  assertEquals(refused[2].subject, MISSED)
  assert(refused[0].key !== refused[1].key, "one Idempotency-Key must never carry two bodies")
})

Deno.test("a scholarship-paid Starter earns no credit (Laws L-29)", async () => {
  assertEquals(isProgramCart(meta), true)
  assertEquals(isProgramCart({}), false)
  assertEquals(isProgramCart(null), false)
  const src = await Deno.readTextFile(new URL("../stripe-webhook/index.ts", import.meta.url))
  assert(src.includes("if (starterBandHasCredit(band) && !isProgramCart(session.metadata)) try {"))
})

Deno.test("the Online Year sign-in code never reads the copy address", async () => {
  for (const f of ["../online-year-signin/index.ts", "./online-year-signin.ts"]) {
    const src = await Deno.readTextFile(new URL(f, import.meta.url))
    assert(!/order-copy|copy_email|\bcc\b/.test(src), f)
  }
})
