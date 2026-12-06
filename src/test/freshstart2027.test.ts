// January fresh-start audience (2026-12-06, Lane 1, Camila's lane ROI review): one Broadcast after the Jan 1 email to
// the Nov + Dec 2026 free-week families who have not bought, Starter and Online Year side by side.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { BROADCAST_AUDIENCES } from "../../supabase/functions/_shared/broadcast-stage-plan";

const sql = readFileSync("supabase/migrations/20261206180000_broadcast_audience_freshstart_2027.sql", "utf8").replace(/\r\n/g, "\n");
const prev = readFileSync("supabase/migrations/20261120120554_waitlist_segments.sql", "utf8").replace(/\r\n/g, "\n");

describe("freshstart_2027 audience", () => {
  it("is a known Broadcast audience", () => {
    expect(BROADCAST_AUDIENCES).toContain("freshstart_2027");
  });

  it("takes Nov 1 to Dec 31 2026 Central free-week families whose last free-week email went 3+ days before", () => {
    expect(sql).toContain("m.created_at >= timestamptz '2026-11-01 00:00:00-05'");
    expect(sql).toContain("m.created_at < timestamptz '2027-01-01 00:00:00-06'");
    expect(sql).toContain("when 'freshstart_2027' then l.on_list and not l.buyer");
    expect(sql).toContain("max(coalesce(m.sent_at, m.scheduled_for)) filter (where m.status in ('sent', 'pending')) as last_q");
    expect(sql).toContain("and l.email in (select f.email from fresh f where f.last_q < p_as_of - interval '3 days')");
    expect(sql).toContain("and l.email not in (select o.email from oy_owner o)");
  });

  it("gives the founder a copy, like every Broadcast audience", () => {
    expect(sql).toContain("'waitlist_cultivators', 'waitlist_practitioners', 'waitlist_upper_bands',\n                     'freshstart_2027')");
  });

  it("is the previous function plus only the new lines", () => {
    const body = (s: string) => s.slice(s.indexOf("CREATE OR REPLACE FUNCTION public.broadcast_audience("), s.indexOf("$function$;"));
    const strip = (s: string) =>
      body(s)
        .replace(/-- NEW 2026-12-06[\s\S]*?\nasked as \(/, "asked as (")
        .replace(/  -- NEW 2026-12-06: January fresh start[\s\S]*?\n  when 'weekly' then not/, "  when 'weekly' then not")
        .replace(",\n                     'freshstart_2027')", ")");
    expect(strip(sql)).toBe(body(prev));
  });
});
