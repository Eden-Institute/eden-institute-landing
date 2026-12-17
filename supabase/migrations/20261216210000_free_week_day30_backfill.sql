-- Free week Day 30 "start week" note (magnet_email_queue position 16), Lane 1, 2026-12-16 (founder: "Build it + test-send").
-- NOT APPLIED by the PR: waits for the founder's go. No table is created, so no grants are needed.
-- ORDER: deploy nurture-emails and resend-waitlist from this PR FIRST, then apply this migration in the same sitting.
-- Deploying first means nobody who signs up in between is missed (the backfill picks up every row the old code queued,
-- and it is idempotent, so re-running it later is safe). Part 1 must be live before the Jan 3 segment refresh
-- (refresh_due, from about 2027-01-02T23:30Z): without it Day 30 rows would drop their families from that Broadcast.
--
-- 1. public.broadcast_audience: the 'freshstart_2027' cohort's "last free-week email" (fresh.last_q) leaves out
--    position 16. Body = live function (pg_get_functiondef, read 2026-12-16 ~14:45 CT) plus the line marked NEW 2026-12-16.
--    Why it matters: broadcast-stage refresh_due re-stages the Broadcast 13665343 segment in the 26 hours before
--    2027-01-04T01:30:00Z and REMOVES anyone who left the audience. A pending Day 30 row (scheduled late December or
--    January) would push last_q past Jan 1, so the family would be removed from the Jan 3 email, and then nurture-emails
--    cancels the same family's Day 30 inside the Dec 28 to Jan 11 window: they would get neither.
--
-- 2. Backfill: every free-week family + band whose next-morning note (position 1) is sent or pending and whose Day 30
--    (8 AM Central on position 1's scheduled_for Central date + 29 days) is still ahead gets a pending position-16 row.
--    - Idempotent: on conflict (recipient_email, band, sequence_position) do nothing.
--    - first_name copied from the position-1 row. created_at = the LATEST created_at of that family + band's rows (their
--      latest sign-up: a family who left and came back has re-queued rows), so the drain's opt-out rule
--      (email_send_blocked(email, 'homeschool', row.created_at)) treats the row as queued at that sign-up, like the
--      family's other live rows. With now(), a family who opted out after signing up would read as NOT blocked. It also
--      keeps the fresh-start cohort test (created_at Nov 1 to Dec 31) from being widened by the backfill.
--    - Left out: internal_testers, @example.test and @edeninstitute.health addresses (as broadcast_audience), and anyone
--      email_send_blocked for the homeschool list as of that sign-up (unsubscribed, hard bounce, complaint), the same
--      rule the drain applies at send time.
--    - Owners, buyers and the Jan 3 cohort inside the window are NOT filtered here: nurture-emails cancels them at send
--      time ("skipped: ..."), the same as for rows queued by resend-waitlist.
--    Expected rows if applied 2026-12-16 ~15:00 CT: 164 rows for 129 families (174 band rows with a future Day 30, minus
--    9 blocked, minus 1 on our own domain, minus 0 testers, minus 0 already present). Day 30 dates run 2026-12-17 to
--    2027-01-23; 68 of the 164 fall in the fresh-start window and will be cancelled at send time for cohort families.
--    Each day later the count drops by that day's Day 30 rows. Count query (read-only, Management API "read_only": true; email_send_blocked inlined because
--    the read-only role cannot execute it) is in the PR description.

-- ── 1. broadcast_audience: fresh.last_q ignores position 16 ─────────────────────────────────
CREATE OR REPLACE FUNCTION public.broadcast_audience(p_audience text, p_as_of timestamp with time zone DEFAULT now())
 RETURNS TABLE(email text, first_name text, band text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
with et as (
  select lower(trim(w.email)) as email, min(w.created_at) as first_at
  from public.waitlist_signups w
  where w.entry_funnel::text = 'edens_table' and w.email is not null
  group by 1
),
quiz_only as (
  -- Took the quiz, never joined the homeschool list (2026-10-15).
  select lower(trim(w.email)) as email, min(w.created_at) as first_at
  from public.waitlist_signups w
  where w.entry_funnel::text = 'quiz_funnel' and w.email is not null
    and lower(trim(w.email)) not in (select e.email from et e)
  group by 1
),
base as (
  select e.email, e.first_at, true as on_list from et e
  union all
  select q.email, q.first_at, false from quiz_only q
),
optout as (
  select lower(trim(x.email)) as email from public.waitlist_signups x where x.unsubscribed_at is not null
  union
  select lower(trim(u.email)) from public.email_list_unsubscribes u where u.list = 'homeschool'
  union
  -- NEW: a quiz-only person who left the quiz emails left the only list they joined.
  select lower(trim(u.email)) from public.email_list_unsubscribes u
  where u.list = 'constitution' and lower(trim(u.email)) in (select q.email from quiz_only q)
),
internal as (
  select lower(trim(t.email)) as email from public.internal_testers t
),
buyers as (
  select lower(trim(o.customer_email)) as email,
    bool_or(o.lookup_key in ('sprouts_starter_unit', 'sprouts_print_set', 'both_bands_print_set')) as owns_sprouts,
    bool_or(o.lookup_key in ('seedlings_starter_unit', 'seedlings_print_set', 'both_bands_print_set')) as owns_seedlings
  from public.orders o
  where o.payment_status = 'paid'
    and o.customer_email is not null
    and coalesce(o.lookup_key, '') not in ('deep_dive_guide', 'bte_paperback_digital', 'bte_paperback_print')
  group by 1
),
kit as (
  -- Kit families: list-announce leaves out everyone on preorder_broadcast_list, every campaign.
  select distinct lower(trim(k.customer_email)) as email from public.preorder_broadcast_list k where k.customer_email is not null
),
eng as (
  select lower(e.recipient) as email,
    bool_or(e.event_type = 'clicked'
      and (coalesce(e.raw->'data'->'click'->>'link', e.clicked_url) ilike any (array['%freebies%', '%.pdf%', '%week-1%']))) as used_free_week,
    max(e.inserted_at) filter (where e.event_type = 'opened'
      or (e.event_type = 'clicked' and coalesce(e.raw->'data'->'click'->>'link', e.clicked_url, '') not ilike '%unsubscribe%')) as last_engaged,
    -- list-announce's dormant test counts ANY open or click (event time = inserted_at).
    max(e.inserted_at) filter (where e.event_type in ('opened', 'clicked')) as last_any
  from public.email_events e
  where e.recipient is not null
  group by 1
),
bands as (
  select lower(m.recipient_email) as email, bool_or(m.band = 'sprouts') as s, bool_or(m.band = 'seedlings') as d
  from public.magnet_email_queue m
  group by 1
),
-- NEW 2026-12-06 (Lane 1, ROI review, founder review page QCHDmDjsyVXp69pmNt3hAj): families who took a free
-- week Nov 1 to Dec 31 2026 (Central), with the time of their LAST free-week email (sent, or still due: a pending
-- row's scheduled_for), so the January fresh-start email waits until their own free-week emails are done. Rows are
-- all created at sign-up, and a both-band family's second band is held and spaced later, so created_at is not it.
fresh as (
  select lower(m.recipient_email) as email,
    -- NEW 2026-12-16: the Day 30 "start week" note (position 16) is not part of the free week; leaving it in would make a
    -- pending Day 30 the family's "last free-week email" and drop them from this audience. nurture-emails skips Day 30
    -- for this cohort around the Jan 3 send, so they get this email instead.
    max(coalesce(m.sent_at, m.scheduled_for)) filter (where m.status in ('sent', 'pending') and m.sequence_position <> 16) as last_q
  from public.magnet_email_queue m
  group by 1
  having bool_or(m.created_at >= timestamptz '2026-11-01 00:00:00-05'
                 and m.created_at < timestamptz '2027-01-01 00:00:00-06')
),
-- NEW 2026-12-06: Online Year buyers (any license, any band), whatever their order rows say.
oy_owner as (
  select distinct lower(trim(p.email)) as email
  from public.online_year_parents p join public.online_year_licenses l on l.parent_id = p.id
),
asked as (
  -- Families the Day 7 check-in has already asked "How did the ... week go?" (live since PR
  -- #576, 2026-09-24 19:16 CDT, so sends from 2026-09-25 00:00 UTC on), plus check-ins still
  -- pending, which will have gone out before any catch-up note does.
  select distinct lower(m.recipient_email) as email
  from public.magnet_email_queue m
  where m.sequence_position = 2
    and (m.status = 'pending' or (m.status = 'sent' and m.sent_at >= timestamptz '2026-09-25 00:00:00+00'))
),
names as (
  -- The homeschool-list name first, then (NEW) the quiz name for quiz-only people.
  select distinct on (lower(trim(w.email))) lower(trim(w.email)) as email, nullif(trim(w.first_name), '') as first_name
  from public.waitlist_signups w
  where w.entry_funnel::text in ('edens_table', 'quiz_funnel') and w.email is not null
  order by lower(trim(w.email)), (w.entry_funnel::text <> 'edens_table'), w.created_at
),
-- NEW 2026-11-17 (area 8 U3, founder tap "Let them back in"): an Advent opt-in made AFTER the family's
-- last voluntary opt-out brings them back for Advent only. A hard bounce, a spam complaint, a deleted
-- contact, or any opt-out newer than their last Advent sign-up still keeps them out
-- (public.email_send_blocked). Every other audience is unaffected: this only widens advent_2026.
advent_back as (
  select lower(trim(o.email)) as email
  from public.seasonal_optins o
  where o.series = 'advent_2026' and o.email is not null
    and not public.email_send_blocked(o.email, 'homeschool', o.last_optin_at)
),
list as (
  select b.email, b.first_at, b.on_list, n.first_name,
    case when coalesce(bd.s, false) and coalesce(bd.d, false) then 'both'
         when coalesce(bd.s, false) then 'sprouts'
         when coalesce(bd.d, false) then 'seedlings'
         else 'none' end as band,
    coalesce(g.used_free_week, false) as used_free_week,
    g.last_engaged,
    g.last_any,
    (cb.email is not null) as buyer,
    coalesce(cb.owns_sprouts, false) as owns_sprouts,
    coalesce(cb.owns_seedlings, false) as owns_seedlings,
    (k.email is not null) as kit,
    (a.email is not null) as asked
  from base b
  left join names n using (email)
  left join bands bd using (email)
  left join eng g using (email)
  left join buyers cb using (email)
  left join kit k using (email)
  left join asked a using (email)
  where (b.email not in (select o.email from optout o where o.email is not null)
         or (p_audience = 'advent_2026' and b.email in (select a.email from advent_back a)))
    and b.email not in (select i.email from internal i where i.email is not null)
    and b.email not like '%@example.test'
    and b.email not like '%@edeninstitute.health'
),
-- NEW 2026-11-17: opt-in seasonal series (Plants of the Nativity).
seasonal as (
  select lower(trim(o.email)) as email, o.series from public.seasonal_optins o where o.email is not null
),
picked as (
  select l.email, l.first_name, l.band
  from list l
  where case
  -- The whole list (Thanksgiving, Christmas): buyers, kit families, new families and the
  -- 90-day quiet readers all included. Opt-outs, testers and test addresses are out above.
  when p_audience = 'everyone' then true
  -- NEW 2026-11-17: Advent opt-ins only, kit families included (they asked for it).
  when p_audience = 'advent_2026' then l.email in (select s.email from seasonal s where s.series = 'advent_2026')
  -- Every other audience leaves kit families out, as list-announce does.
  when l.kit then false
  -- NEW: the catch-up notes are about the free week, so homeschool-list families only.
  when p_audience like 'catchup_%' and not l.on_list then false
  -- 2026-11-19/20: curriculum-finder and grade 6-12 waitlist sign-ups never asked for the free week, so no free-week catch-up notes.
  when p_audience like 'catchup_%' and not exists (select 1 from public.waitlist_signups w2 where lower(trim(w2.email)) = l.email and w2.entry_funnel::text = 'edens_table' and coalesce(w2.source, '') not in ('curriculum_finder', 'cultivators_waitlist', 'practitioners_waitlist')) then false
  else case p_audience
  when 'catchup_used_sprouts' then not l.buyer and not l.asked and l.first_at < p_as_of - interval '12 days' and l.used_free_week and l.band = 'sprouts'
  when 'catchup_used_seedlings' then not l.buyer and not l.asked and l.first_at < p_as_of - interval '12 days' and l.used_free_week and l.band = 'seedlings'
  when 'catchup_used_both' then not l.buyer and not l.asked and l.first_at < p_as_of - interval '12 days' and l.used_free_week and l.band in ('both', 'none')
  when 'catchup_unused' then not l.buyer and not l.asked and l.first_at < p_as_of - interval '12 days' and not l.used_free_week and l.last_engaged is not null
  when 'catchup_quiet' then not l.buyer and not l.asked and l.first_at < p_as_of - interval '12 days' and not l.used_free_week and l.last_engaged is null
  -- 2026-11-20 (founder: waitlist segments for the blasts): the Cultivators (6-8) and Practitioners (9-12)
  -- waitlists, from public.band_waitlist. Kit families stay out (above), as everywhere but 'everyone'.
  when 'waitlist_cultivators' then l.email in (select lower(trim(bw.email)) from public.band_waitlist bw where bw.band = 'cultivators')
  when 'waitlist_practitioners' then l.email in (select lower(trim(bw.email)) from public.band_waitlist bw where bw.band = 'practitioners')
  when 'waitlist_upper_bands' then l.email in (select lower(trim(bw.email)) from public.band_waitlist bw)
  -- NEW 2026-12-06: January fresh start (Starter and Online Year side by side), Nov + Dec 2026 free-week families
  -- who have not bought anything (Starter, printed set or Online Year), with no free-week email due and the last
  -- one sent 3+ days before the send.
  when 'freshstart_2027' then l.on_list and not l.buyer
    and l.email in (select f.email from fresh f where f.last_q < p_as_of - interval '3 days')
    and l.email not in (select o.email from oy_owner o)
  when 'weekly' then not (l.first_at < p_as_of - interval '90 days' and (l.last_any is null or l.last_any < p_as_of - interval '90 days'))
  when 'weekly_skip_sprouts_owners' then not l.owns_sprouts
    and not (l.first_at < p_as_of - interval '90 days' and (l.last_any is null or l.last_any < p_as_of - interval '90 days'))
  when 'weekly_skip_seedlings_owners' then not l.owns_seedlings
    and not (l.first_at < p_as_of - interval '90 days' and (l.last_any is null or l.last_any < p_as_of - interval '90 days'))
  else false
  end
  end
)
select p.email, p.first_name, p.band from picked p
union all
-- NEW 2026-10-16 (founder: "I want to receive the emails as well to hello so I can watch as they
-- come in"): the founder address from app_settings gets a copy of every Friday Broadcast, in every
-- audience, whatever its own opt-out rows say. Never a second copy if it is already in the audience.
select f.email, 'Camila', 'none'
from (select distinct lower(trim(s.founder_email)) as email from public.app_settings s
      where nullif(trim(s.founder_email), '') is not null) f
where p_audience in ('everyone', 'weekly', 'weekly_skip_sprouts_owners', 'weekly_skip_seedlings_owners',
                     'catchup_used_sprouts', 'catchup_used_seedlings', 'catchup_used_both',
                     'catchup_unused', 'catchup_quiet', 'advent_2026',
                     'waitlist_cultivators', 'waitlist_practitioners', 'waitlist_upper_bands',
                     'freshstart_2027')
  and not exists (select 1 from picked p where p.email = f.email)
order by 1;
$function$;

-- ── 2. backfill position 16 ────────────────────────────────────────────────────────────────

insert into public.magnet_email_queue (recipient_email, first_name, band, sequence_position, scheduled_for, status, created_at)
select m1.recipient_email,
       m1.first_name,
       m1.band,
       16,
       ((((m1.scheduled_for at time zone 'America/Chicago')::date + 29) + time '08:00') at time zone 'America/Chicago'),
       'pending',
       q.queued_at
from public.magnet_email_queue m1
cross join lateral (
  select max(x.created_at) as queued_at
  from public.magnet_email_queue x
  where x.recipient_email = m1.recipient_email and x.band = m1.band
) q
where m1.sequence_position = 1
  and m1.status in ('sent', 'pending')
  and m1.band in ('sprouts', 'seedlings')
  and m1.scheduled_for is not null
  and ((((m1.scheduled_for at time zone 'America/Chicago')::date + 29) + time '08:00') at time zone 'America/Chicago') > now()
  and lower(trim(m1.recipient_email)) not in (select lower(trim(t.email)) from public.internal_testers t where t.email is not null)
  and m1.recipient_email not ilike '%@example.test'
  and m1.recipient_email not ilike '%@edeninstitute.health'
  and not public.email_send_blocked(m1.recipient_email, 'homeschool', q.queued_at)
on conflict (recipient_email, band, sequence_position) do nothing;
