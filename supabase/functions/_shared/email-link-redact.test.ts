// deno test --no-lock --allow-read supabase/functions/_shared/email-link-redact.test.ts
// 2026-12-15 (ticket "Wired results link hole"): email_events stores clicked links without their private part.
import { assert, assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { OWN_LINK_HOST, PRIVATE_LINK_PARAM, redactClickEvent, redactPrivateLink } from "./email-link-redact.ts";

const SITE = "https://edeninstitute.health";

Deno.test("a private results link keeps its page and tags, never its token", () => {
  const url = `${SITE}/wired/results?t=eyJ2IjoxfQ.c2ln&utm_source=email&utm_medium=email&utm_campaign=learner_quiz#child=2222`;
  assertEquals(redactPrivateLink(url), `${SITE}/wired/results?t=redacted&utm_source=email&utm_medium=email&utm_campaign=learner_quiz#child=2222`);
});

Deno.test("every private link our emails carry is redacted; ordinary links are untouched", () => {
  const cases: [string, string][] = [
    [`${SITE}/wired/delete?c=abc`, `${SITE}/wired/delete?c=redacted`],
    [`${SITE}/wired/observer?c=abc&utm_source=email`, `${SITE}/wired/observer?c=redacted&utm_source=email`],
    [`${SITE}/wired/retake?r=abc`, `${SITE}/wired/retake?r=redacted`],
    [`${SITE}/partner-sample?k=abc`, `${SITE}/partner-sample?k=redacted`],
    [`${SITE}/unsubscribe?token=abc&list=x`, `${SITE}/unsubscribe?token=redacted&list=x`],
    [`${SITE}/wired#pilot=abc`, `${SITE}/wired#pilot=redacted`],
    [`${SITE}/starter/downloads?t=abc`, `${SITE}/starter/downloads?t=redacted`],
    [`${SITE}/homeschool?utm_source=email&utm_content=arc_1`, `${SITE}/homeschool?utm_source=email&utm_content=arc_1`],
    [`${SITE}/wired/results?utm_content=x#child=2222`, `${SITE}/wired/results?utm_content=x#child=2222`],
  ];
  for (const [inp, want] of cases) assertEquals(redactPrivateLink(inp), want, inp);
  assertEquals(redactPrivateLink(null), null);
  // idempotent
  const once = redactPrivateLink(cases[0][0])!;
  assertEquals(redactPrivateLink(once), once);
});

Deno.test("the raw copy of a click event carries the redacted link; nothing else changes", () => {
  const ev = { type: "email.clicked", created_at: "x", data: { email_id: "e1", to: ["a@b.co"], click: { link: `${SITE}/wired/results?t=SECRET`, ipAddress: "1.2.3.4" } } };
  const out = redactClickEvent(ev);
  assertEquals(out.data.click.link, `${SITE}/wired/results?t=redacted`);
  assertEquals(out.data.click.ipAddress, "1.2.3.4");
  assertEquals(out.data.email_id, "e1");
  assertEquals(ev.data.click.link, `${SITE}/wired/results?t=SECRET`, "the event itself is not mutated");
  const opened = { type: "email.opened", data: { email_id: "e2" } };
  assertEquals(redactClickEvent(opened), opened);
});


Deno.test("round 2: guide access= is private too; only OUR hosts are touched (third-party &t= stays)", () => {
  const cases: [string, string][] = [
    [`${SITE}/guide/x?access=abc&utm_source=email`, `${SITE}/guide/x?access=redacted&utm_source=email`],
    ["https://www.edeninstitute.health/wired/results?t=abc", "https://www.edeninstitute.health/wired/results?t=redacted"],
    ["https://noeqztssupewjidpvhar.supabase.co/functions/v1/unsubscribe?token=abc", "https://noeqztssupewjidpvhar.supabase.co/functions/v1/unsubscribe?token=redacted"],
    ["https://www.youtube.com/watch?v=abc&t=42", "https://www.youtube.com/watch?v=abc&t=42"],
    ["https://youtu.be/abc?t=42", "https://youtu.be/abc?t=42"],
    ["https://edeninstitute.health.evil.example/x?t=abc", "https://edeninstitute.health.evil.example/x?t=abc"],
    ["https://notedeninstitute.health/x?t=abc", "https://notedeninstitute.health/x?t=abc"],
  ];
  for (const [inp, want] of cases) assertEquals(redactPrivateLink(inp), want, inp);
});

Deno.test("the cleanup migration for stored rows uses the same two patterns", () => {
  const sql = Deno.readTextFileSync(new URL("../../migrations/20261215120000_email_events_redact_private_links.sql", import.meta.url));
  const params = sql.match(/'\(\[\?&#\][^']*'/g) ?? [];
  assertEquals(params.length, 4, "the parameter pattern, 4 times");
  for (const u of params) assertEquals(u.slice(1, -1), PRIVATE_LINK_PARAM.source);
  const hosts = sql.match(/~\* '[^']*'/g) ?? [];
  assertEquals(hosts.length, 2, "the host check, on both updates");
  // the SQL spells the host pattern without JS escaping of "/" (Postgres ARE), case-insensitive by ~*
  for (const h of hosts) assertEquals(h.slice(4, -1), OWN_LINK_HOST.source.replace(/\\\//g, "/"));
  assert(OWN_LINK_HOST.flags.includes("i"));
});
