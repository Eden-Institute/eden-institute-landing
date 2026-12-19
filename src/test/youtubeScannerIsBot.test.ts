/**
 * YouTube link scanner = bot (L2 2026-12-19, migration 20261219160000). The scanner visits every link in a new
 * video's description with a real browser and a referrer YouTube never sends (our own site, Instagram, Stripe...),
 * and "clicks" the main button. 257 such visits in 30 days, 0 with a second page, 0 sign-ups, 0 youtube.com
 * referrers ever; 5 of 8 Starter buy clicks were it. These checks pin the rule in both functions and the backfill,
 * and fail before the migration exists.
 */
import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const dir = join(__dirname, "..", "..", "supabase", "migrations");
const file = readdirSync(dir).find((f) => /_youtube_link_scanner_is_bot\.sql$/.test(f));
const sql = file ? readFileSync(join(dir, file), "utf8") : "";
const code = sql.replace(/--[^\n]*/g, " ");

function fnBody(name: string): string {
  const m = code.match(new RegExp(String.raw`create or replace function public\.${name}\(([\s\S]*?)\$function\$;`, "i"));
  return m ? m[1] : "";
}

const UA_RULE =
  "v_bot := v_ua ~* '(bot|crawl|spider|slurp|bingpreview|facebookexternalhit|headless|monitor|lighthouse|preview|curl|wget|python-requests|axios|node-fetch|semrush|ahrefs|dataprovider)';";
const NOT_YOUTUBE = String.raw`!~* '(^|\.)youtube\.com$|^youtu\.be$'`;

// A TypeScript copy of the SQL rule. The cases below DOCUMENT what the rule decides; they do not run Postgres.
// The SQL itself is proven after apply by calling record_page_view inside a rolled-back transaction (see PR #977).
function scanner(utmSource: string | null, referrerHost: string | null): boolean {
  return (
    (utmSource ?? "").trim().toLowerCase() === "youtube" &&
    referrerHost !== null &&
    !/(^|\.)youtube\.com$|^youtu\.be$/i.test(referrerHost)
  );
}

describe("YouTube link scanner is a bot", () => {
  it("the migration exists once", () => {
    expect(file).toBeTruthy();
    expect(readdirSync(dir).filter((f) => /_youtube_link_scanner_is_bot\.sql$/.test(f))).toHaveLength(1);
  });

  it("record_page_view keeps the user-agent rule and adds the YouTube-referrer rule", () => {
    const b = fnBody("record_page_view");
    expect(b).toContain(UA_RULE);
    expect(b).toContain("if lower(trim(coalesce(p_utm_source, ''))) = 'youtube'");
    expect(b).toContain("and v_ref is not null");
    expect(b).toContain(`and v_ref ${NOT_YOUTUBE} then`);
    // The rule runs before the insert, and the insert still stores is_bot.
    expect(b.indexOf("'youtube'")).toBeLessThan(b.indexOf("insert into public.page_views"));
    expect(b).toContain("v_hash, coalesce(v_bot,false));");
  });

  it("record_cta_click marks a click bot when the same visitor's page view was a bot in the last hour", () => {
    const b = fnBody("record_cta_click");
    expect(b).toContain(UA_RULE);
    expect(b).toMatch(/where visitor_hash = v_hash and is_bot and occurred_at > now\(\) - interval '1 hour'\) then\s+v_bot := true;/);
    // The hash must exist before it is used.
    expect(b.indexOf("v_hash := left(encode(")).toBeLessThan(b.indexOf("where visitor_hash = v_hash and is_bot"));
    expect(b).toContain("placement, visitor_hash, is_bot)");
  });

  it("the backfill uses the same rule and only re-flags rows", () => {
    expect(code).toMatch(/update public\.page_views\s+set is_bot = true\s+where not is_bot/);
    expect(code).toContain(`and referrer_host ${NOT_YOUTUBE};`);
    expect(code).toMatch(/update public\.cta_events c\s+set is_bot = true/);
    expect(code).not.toMatch(/\bdelete\s+from\b/i);
    expect(code).not.toMatch(/\b(drop|revoke|grant)\b/i);
  });

  it.each([
    ["youtube", "edeninstitute.health", true],
    ["youtube", "www.instagram.com", true],
    ["YouTube ", "dashboard.stripe.com", true],
    ["youtube", "notyoutube.com", true],
    ["youtube", "www.youtube.com", false],
    ["youtube", "m.youtube.com", false],
    ["youtube", "youtu.be", false],
    ["youtube", null, false],
    ["facebook", "edeninstitute.health", false],
  ])("documents the rule: utm_source %s from %s -> bot %s", (src, ref, want) => {
    expect(scanner(src, ref)).toBe(want);
  });
});
