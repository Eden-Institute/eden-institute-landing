/**
 * YouTube link scanner, part 2 (L2 2026-12-19, migration 20261219190000): youtube-tagged hits with NO referrer are a
 * bot when 5+ hits on the same video's links (same utm_campaign) came in the 60 seconds before. 30 days: 66 of 98 such
 * views matched (bursts average ~23 hits a video), 0 YouTube sign-ups; the other 32 stay human. These checks pin the
 * rule, prove the rest of record_page_view is exactly part 1's body, and fail before the migration exists.
 */
import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const dir = join(__dirname, "..", "..", "supabase", "migrations");
const read = (re: RegExp) => {
  const f = readdirSync(dir).find((x) => re.test(x));
  return f ? readFileSync(join(dir, f), "utf8") : "";
};
const strip = (s: string) => s.replace(/--[^\n]*/g, " ");
const part2 = strip(read(/_youtube_scanner_burst_is_bot\.sql$/));
const part1 = strip(read(/_youtube_link_scanner_is_bot\.sql$/));

function pageViewFn(code: string): string {
  const m = code.match(/create or replace function public\.record_page_view\(([\s\S]*?)\$function\$;/i);
  return m ? m[1] : "";
}
const BURST = /\n\s*if not coalesce\(v_bot, false\)\s+and lower\(trim\(coalesce\(p_utm_source, ''\)\)\) = 'youtube'\s+and v_ref is null\s+and \(select count\(\*\) from public\.page_views b\s+where lower\(trim\(coalesce\(b\.utm_source, ''\)\)\) = 'youtube'\s+and b\.utm_campaign is not distinct from left\(p_utm_campaign, 100\)\s+and b\.occurred_at > now\(\) - interval '60 seconds'\) >= 5 then\s+v_bot := true;\s+end if;/;

describe("YouTube link scanner, part 2: no-referrer hits inside a burst", () => {
  it("the migration exists once", () => {
    expect(part2).not.toBe("");
    expect(readdirSync(dir).filter((f) => /_youtube_scanner_burst_is_bot\.sql$/.test(f))).toHaveLength(1);
  });

  it("record_page_view adds the burst rule and is otherwise exactly part 1's body", () => {
    const fn = pageViewFn(part2);
    expect(fn).toMatch(BURST);
    const norm = (s: string) => s.replace(/\s+/g, " ").trim();
    expect(norm(fn.replace(BURST, "\n"))).toBe(norm(pageViewFn(part1)));
    // The rule runs before the insert.
    expect(fn.indexOf("interval '60 seconds'")).toBeLessThan(fn.indexOf("insert into public.page_views"));
  });

  it("record_cta_click is not redefined (it already inherits a bot page view from the last hour)", () => {
    expect(part2).not.toMatch(/function public\.record_cta_click/i);
  });

  it("the backfill uses the same rule and only re-flags rows", () => {
    expect(part2).toMatch(/update public\.page_views n\s+set is_bot = true\s+where not n\.is_bot/);
    expect(part2).toContain("and n.referrer_host is null");
    expect(part2).toMatch(/b\.id <> n\.id\s+and b\.occurred_at between n\.occurred_at - interval '60 seconds' and n\.occurred_at\) >= 5;/);
    expect(part2).toMatch(/update public\.cta_events c\s+set is_bot = true/);
    expect(part2).not.toMatch(/\b(delete\s+from|drop|revoke|grant)\b/i);
  });
});
