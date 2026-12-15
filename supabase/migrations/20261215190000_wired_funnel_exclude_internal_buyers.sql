-- 2026-12-15, Lane 2 (punch 19cabe10, review round 2): the Wired purchase counts in public.wired_funnel_daily
-- leave out internal and test sales, the way the orders-based founder numbers already do.
--
-- Why: create-checkout-e2e can now sell a Wired cart with a Stripe test card (always bought as hello@). The grant
-- writes a wired_buyers row for it, and wired_buyers has no internal flag (only orders does, via
-- orders_set_internal_trg). wired_funnel_daily counted every wired_buyers row, and it is what the 8 AM digest
-- (notify-founder-digest) and the Friday briefing (weekly-trends-digest) show as "Blueprints" and "Family Maps",
-- so one test run would have appeared as a real sale.
--
-- Change: ONLY the buys CTE. A buyer row is left out when its email is internal (public.is_internal_person, THE
-- rule since 20261130200504) or its order is internal (orders.is_internal: a cs_test_ session, metadata e2e_test,
-- the TESTER code, or an internal email). Every column, name, type and order is unchanged, so CREATE OR REPLACE
-- applies and both readers keep working. The other CTEs are copied verbatim from 20261120214108 (the live
-- definition was read with pg_get_viewdef on 2026-12-15 and matches it).
-- Live data at build time: 0 wired_buyers rows, so no historical number changes. Idempotent.

create or replace view public.wired_funnel_daily with (security_invoker = true) as
with days as (
  select d::date as day
  from generate_series((now() at time zone 'America/Chicago')::date - 400, (now() at time zone 'America/Chicago')::date, interval '1 day') d
),
clicks as (
  select (occurred_at at time zone 'America/Chicago')::date as day,
         count(*) filter (where cta = 'wired') as clicks,
         count(*) filter (where cta = 'wired_start') as starts
  from public.cta_events
  where cta in ('wired', 'wired_start') and coalesce(is_bot, false) = false
  group by 1
),
done as (
  select (completed_at at time zone 'America/Chicago')::date as day,
         count(*) as completions,
         count(*) filter (where grade_at_quiz between 0 and 2) as completions_k2,
         count(*) filter (where grade_at_quiz between 3 and 5) as completions_g3_5,
         count(*) filter (where grade_at_quiz between 6 and 8) as completions_g6_8,
         count(*) filter (where grade_at_quiz between 9 and 12) as completions_g9_12
  from public.wired_sessions
  where rater_role = 'mom' and child_id is not null and completed_at is not null and not is_pilot_retake
  group by 1
),
fams as (
  select (created_at at time zone 'America/Chicago')::date as day, count(*) as new_families
  from public.wired_families group by 1
),
buys as (
  select (b.purchased_at at time zone 'America/Chicago')::date as day,
         count(*) filter (where b.product = 'blueprint') as blueprints,
         count(*) filter (where b.product in ('family_map', 'blueprint_upgrade', 'family_map_upgrade')) as family_maps
  from public.wired_buyers b
  left join public.orders o on o.id = b.order_id
  where not public.is_internal_person(b.email)
    and not coalesce(o.is_internal, false)
  group by 1
)
select d.day,
       coalesce(c.clicks, 0)::int as clicks,
       coalesce(c.starts, 0)::int as starts,
       coalesce(x.completions, 0)::int as completions,
       coalesce(x.completions_k2, 0)::int as completions_k2,
       coalesce(x.completions_g3_5, 0)::int as completions_g3_5,
       coalesce(x.completions_g6_8, 0)::int as completions_g6_8,
       coalesce(x.completions_g9_12, 0)::int as completions_g9_12,
       coalesce(f.new_families, 0)::int as new_learner_emails,
       coalesce(b.blueprints, 0)::int as blueprints,
       coalesce(b.family_maps, 0)::int as family_maps
from days d
left join clicks c on c.day = d.day
left join done x on x.day = d.day
left join fams f on f.day = d.day
left join buys b on b.day = d.day;

-- Unchanged access (service role only), restated so this file grants the view it replaces.
revoke all on public.wired_funnel_daily from anon, authenticated;
grant select on public.wired_funnel_daily to service_role;
