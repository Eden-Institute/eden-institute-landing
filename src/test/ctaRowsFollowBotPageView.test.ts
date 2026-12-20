/**
 * Button rows written just BEFORE their own bot page view (L2 2026-12-20, migration 20261220170000). On 12/19 the
 * YouTube scanner's 'saw the buy button' row landed 11 ms before its page view and was stored as a person. Now a bot
 * page view relabels the same visitor's cta_seen + cta_events rows from the last 60 seconds. These checks pin the
 * block, prove the rest of record_page_view is exactly #983's body, and fail before the migration exists.
 */
import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const dir = join(__dirname, "..", "..", "supabase", "migrations");
const read = (re: RegExp) => {
  const f = readdirSync(dir).find((x) => re.test(x));
  return f ? readFileSync(join(dir, f), "utf8").replace(/\r\n/g, "\n") : "";
};
const strip = (s: string) => s.replace(/--[^\n]*/g, " ");
const mig = strip(read(/_cta_rows_follow_bot_page_view\.sql$/));
const prev = strip(read(/_youtube_scanner_burst_is_bot\.sql$/));

function pageViewFn(code: string): string {
  const m = code.match(/create or replace function public\.record_page_view\(([\s\S]*?)\$function\$;/i);
  return m ? m[1] : "";
}
const RELABEL =
  /\n\s*if coalesce\(v_bot, false\) then\s+update public\.cta_seen set is_bot = true\s+where visitor_hash = v_hash and not is_bot and occurred_at > now\(\) - interval '60 seconds';\s+update public\.cta_events set is_bot = true\s+where visitor_hash = v_hash and not is_bot and occurred_at > now\(\) - interval '60 seconds';\s+end if;/;

describe("button rows follow their visitor's bot page view", () => {
  it("the migration exists once", () => {
    expect(mig).not.toBe("");
    expect(readdirSync(dir).filter((f) => /_cta_rows_follow_bot_page_view\.sql$/.test(f))).toHaveLength(1);
  });

  it("record_page_view adds the relabel block AFTER the insert and is otherwise exactly #983's body", () => {
    const fn = pageViewFn(mig);
    expect(fn).toMatch(RELABEL);
    expect(fn.search(RELABEL)).toBeGreaterThan(fn.indexOf("insert into public.page_views"));
    const norm = (s: string) => s.replace(/\s+/g, " ").trim();
    expect(norm(fn.replace(RELABEL, "\n"))).toBe(norm(pageViewFn(prev)));
  });

  it("only re-flags rows: no other function, no delete, no grant changes", () => {
    expect(mig).not.toMatch(/function public\.record_cta_(seen|click)/i);
    expect(mig).not.toMatch(/\b(delete\s+from|drop|revoke|grant|truncate)\b/i);
  });

  it("the backfill uses the same 60-second rule for both tables", () => {
    expect(mig).toMatch(/update public\.cta_seen s\s+set is_bot = true\s+where not s\.is_bot/);
    expect(mig).toContain("p.occurred_at between s.occurred_at and s.occurred_at + interval '60 seconds'");
    expect(mig).toMatch(/update public\.cta_events c\s+set is_bot = true\s+where not c\.is_bot/);
    expect(mig).toContain("p.occurred_at between c.occurred_at and c.occurred_at + interval '60 seconds'");
  });
});
