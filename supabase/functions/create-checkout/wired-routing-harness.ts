// supabase/functions/create-checkout/wired-routing-harness.ts
//
// Test harness (punch 19cabe10, 2026-12-15): boots the REAL create-checkout module, or the real
// create-checkout-e2e twin, on a loopback port, with PostgREST and Stripe faked at fetch(). Used by
// wired-routing-e2e.test.ts and wired-routing-live.test.ts. Each test FILE runs in its own isolate, so the
// E2E flag set by the twin never reaches the live module. Not imported by index.ts, so it is never deployed.

export const FAM = "11111111-1111-4111-8111-111111111111";
export const KIDS = Array.from({ length: 7 }, (_, i) => `22222222-2222-4222-8222-22222222222${i}`);
export const FAMILY_EMAIL = "mom@example.com";
export const TEST_FAMILY_EMAIL = "hello+wiredtest@edeninstitute.health";
export const E2E_TOKEN = "e2e-token-e2e-token-e2e-token-0123";
export const PREVIEW_TOKEN = "wired-preview-wired-preview-0123456";

export interface Call { method: string; url: URL; body: string; headers: Headers }

export interface Harness {
  calls: Call[];
  rows: Record<string, Record<string, unknown>[]>;
  post: (body: Record<string, unknown>, headers?: Record<string, string>) => Promise<{ status: number; json: Record<string, unknown> }>;
  resultsToken: string;
  /** The form fields of the last Stripe Checkout Session create call. */
  lastSession: () => URLSearchParams | null;
  reset: (rows?: Record<string, Record<string, unknown>[]>) => void;
}

export function baseRows(children = 2, email = FAMILY_EMAIL): Record<string, Record<string, unknown>[]> {
  return {
    wired_families: [{ id: FAM, email, first_name: "Ann" }],
    wired_children: KIDS.slice(0, children).map((id, i) => ({
      id, family_id: FAM, nickname: `Kid${i}`, unlocked_via: "free", removed_at: null, created_at: String(i),
    })),
    wired_buyers: [],
    wired_unlocks: [],
    wired_pending_checkouts: [],
  };
}

const SUPABASE = "https://fake-project.supabase.test";
const LIVE_PRICE = (k: string) => `price_live_${k}`;

function jsonResponse(status: number, body: unknown): Response {
  return new Response(body === null ? null : JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

export async function bootCreateCheckout(mode: "e2e" | "live"): Promise<Harness> {
  Deno.env.set("SUPABASE_URL", SUPABASE);
  Deno.env.set("SUPABASE_SERVICE_ROLE_KEY", "service-role-fake");
  Deno.env.set("SUPABASE_ANON_KEY", "anon-fake");
  Deno.env.set("STRIPE_SECRET_KEY", "sk_live_fake_never_used_in_e2e");
  Deno.env.set("STRIPE_TEST_SECRET_KEY", "sk_test_fake");
  Deno.env.set("E2E_TEST_TOKEN", E2E_TOKEN);
  Deno.env.set("WIRED_PREVIEW_TOKEN", PREVIEW_TOKEN);
  Deno.env.set("WIRED_LINK_SECRET", "test-secret-test-secret-test-secret-0123");
  Deno.env.delete("WIRED_ENABLED");
  Deno.env.delete("SENTRY_DSN");

  const h = { calls: [] as Call[], rows: baseRows() };
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const req = new Request(input, init);
    const url = new URL(req.url);
    if (url.hostname === "127.0.0.1") return realFetch(input, init);
    const body = req.method === "GET" || req.method === "HEAD" ? "" : await req.text();
    h.calls.push({ method: req.method, url, body, headers: req.headers });

    if (url.hostname === "api.stripe.com") {
      if (req.method === "POST" && url.pathname === "/v1/checkout/sessions") {
        return jsonResponse(200, { id: "cs_test_wired_1", object: "checkout.session", url: "https://checkout.stripe.com/c/pay/cs_test_wired_1" });
      }
      if (req.method === "GET" && url.pathname === "/v1/prices") {
        const keys = [...url.searchParams.entries()].filter(([k]) => k.startsWith("lookup_keys")).map(([, v]) => v);
        return jsonResponse(200, { object: "list", has_more: false, data: keys.map((k) => ({ id: LIVE_PRICE(k), object: "price", lookup_key: k })) });
      }
      return jsonResponse(404, { error: { message: `fake stripe: no route ${req.method} ${url.pathname}` } });
    }

    if (url.origin === SUPABASE && url.pathname.startsWith("/rest/v1/")) {
      const table = url.pathname.slice("/rest/v1/".length);
      if (table.startsWith("rpc/")) return jsonResponse(404, { message: "fake postgrest: no rpc" });
      const wantsObject = (req.headers.get("accept") ?? "").includes("vnd.pgrst.object");
      if (req.method === "GET") {
        let rows = [...(h.rows[table] ?? [])];
        for (const [k, v] of url.searchParams.entries()) {
          if (v.startsWith("eq.")) rows = rows.filter((r) => !(k in r) || String(r[k]) === v.slice(3));
        }
        if (wantsObject) return rows.length ? jsonResponse(200, rows[0]) : jsonResponse(406, { message: "no rows" });
        return jsonResponse(200, rows);
      }
      if (req.method === "POST") {
        const payload = JSON.parse(body || "{}");
        const row = { id: "pend-e2e-1", ...payload };
        (h.rows[table] ??= []).push(row);
        return jsonResponse(201, wantsObject ? row : [row]);
      }
      if (req.method === "PATCH") return jsonResponse(200, []);
    }
    return jsonResponse(404, { message: `fake: no route ${req.method} ${url}` });
  };

  // std's serve() listens on 0.0.0.0:8000; move it to a free loopback port so tests never collide.
  let port = 0;
  const realListen = Deno.listen;
  // deno-lint-ignore no-explicit-any
  (Deno as any).listen = (opts: Deno.TcpListenOptions) => {
    const l = realListen({ ...opts, hostname: "127.0.0.1", port: 0 });
    port = (l.addr as Deno.NetAddr).port;
    return l;
  };
  if (mode === "e2e") await import("../create-checkout-e2e/index.ts");
  else await import("./index.ts");
  // deno-lint-ignore no-explicit-any
  (Deno as any).listen = realListen;
  if (!port) throw new Error("harness: create-checkout did not start listening");

  const { signWiredToken } = await import("../_shared/wired-token.ts");
  const resultsToken = await signWiredToken({ familyId: FAM, purpose: "results" });

  return {
    calls: h.calls,
    rows: h.rows,
    resultsToken,
    post: async (body, headers = {}) => {
      const res = await realFetch(`http://127.0.0.1:${port}/`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers },
        body: JSON.stringify(body),
      });
      return { status: res.status, json: await res.json() };
    },
    lastSession: () => {
      const c = [...h.calls].reverse().find((x) => x.method === "POST" && x.url.pathname === "/v1/checkout/sessions");
      return c ? new URLSearchParams(c.body) : null;
    },
    reset: (rows) => {
      h.calls.length = 0;
      for (const k of Object.keys(h.rows)) delete h.rows[k];
      Object.assign(h.rows, rows ?? baseRows());
    },
  };
}
