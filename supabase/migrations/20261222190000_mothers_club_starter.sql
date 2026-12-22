-- ============================================================================
-- Free 9-week Starters for Megan Myrick's Mothers Club (Camila's taps 2026-12-22: sign-up page, 100 gifts).
--
-- 1. mothers_club_claim: one claim = one pending starter_deliveries row with a `gift_club_mothers_` key (the usual
--    Starter rail stamps and emails it with the founder-gift wording) + the family on the homeschool list
--    (waitlist_signups + signup_events, source mothers_club). One transaction under one advisory lock, so two
--    claims at the same moment can never go past 100. One gift per family. An opt-out she made before stays.
--    Written directly, not through resend-waitlist: joining here starts NO automatic email series.
-- 2. mothers_club_open: is there a gift left? (the page shows the "all claimed" words when not)
-- 3. broadcast_audience: a club family counts as owning that band's Starter, so list emails that skip Starter
--    owners, free-week catch-ups and the January fresh start leave them out. Nobody else's membership changes.
--
-- Count for Camila: select count(*), count(first_downloaded_at) from starter_deliveries
--                   where stripe_checkout_session_id like 'gift\_club\_mothers\_%';
-- ============================================================================

create or replace function public.mothers_club_claim(p_email text, p_first_name text, p_band text, p_attribution jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  c_cap    constant integer := 100;
  v_email  text := lower(btrim(p_email));
  v_first  text := nullif(btrim(p_first_name), '');
  v_a      jsonb := coalesce(p_attribution, '{}'::jsonb);
  v_status text := 'claimed';
  v_key    text;
  v_wid    uuid;
  v_new    boolean := true;
begin
  if coalesce(v_email, '') !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' or p_band is null or p_band not in ('sprouts', 'seedlings') then
    raise exception 'mothers_club_claim: a valid email and band are required' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtext('mothers_club_claim'));

  -- The cap first: once all 100 are gone everyone gets 'full', so the answer never shows who has a Starter.
  if (select count(*) from public.starter_deliveries d where d.stripe_checkout_session_id like 'gift\_club\_mothers\_%') >= c_cap then
    return jsonb_build_object('status', 'full');
  elsif exists (select 1 from public.starter_deliveries d
              where lower(btrim(d.email)) = v_email
                and (d.stripe_checkout_session_id like 'gift\_club\_mothers\_%' or d.band = p_band)) then
    v_status := 'already'; -- one gift per family, and never a second copy of a Starter she has
  else
    v_key := 'gift_club_mothers_' || p_band || '_' || replace(gen_random_uuid()::text, '-', '');
    insert into public.starter_deliveries (stripe_checkout_session_id, email, purchaser_name, status, band, download_token)
    values (v_key, v_email, v_first, 'pending', p_band, replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''));
  end if;

  -- The list she was told she joins. An existing row (and any opt-out on it) is left exactly as it is.
  insert into public.waitlist_signups (email, first_name, entry_funnel, source, source_url, consents, utm_source, utm_medium, utm_campaign, utm_content)
  values (v_email, v_first, 'edens_table', 'mothers_club', 'https://edeninstitute.health/mothers-club',
          jsonb_build_object('friday_email', true, 'at', now(), 'via', 'mothers_club_page'),
          v_a->>'utm_source', v_a->>'utm_medium', v_a->>'utm_campaign', v_a->>'utm_content')
  on conflict (email, entry_funnel) do nothing
  returning id into v_wid;
  if v_wid is null then
    v_new := false;
    select w.id into v_wid from public.waitlist_signups w where w.email = v_email and w.entry_funnel = 'edens_table';
  end if;
  insert into public.signup_events (email, entry_funnel, source, source_url, waitlist_signup_id, new_signup, utm_source, utm_medium, utm_campaign, utm_content)
  values (v_email, 'edens_table', 'mothers_club', 'https://edeninstitute.health/mothers-club', v_wid, v_new,
          v_a->>'utm_source', v_a->>'utm_medium', v_a->>'utm_campaign', v_a->>'utm_content');

  return jsonb_build_object('status', v_status, 'key', v_key);
end;
$function$;

create or replace function public.mothers_club_open()
returns boolean
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
  select count(*) < 100 from public.starter_deliveries d where d.stripe_checkout_session_id like 'gift\_club\_mothers\_%';
$function$;

revoke all on function public.mothers_club_claim(text, text, text, jsonb) from public, anon, authenticated;
revoke all on function public.mothers_club_open() from public, anon, authenticated;
grant execute on function public.mothers_club_claim(text, text, text, jsonb) to service_role;
grant execute on function public.mothers_club_open() to service_role;

-- broadcast_audience: edited in place so nothing else in it can drift. Each anchor must be there exactly once.
do $patch$
declare
  d text := pg_get_functiondef('public.broadcast_audience(text, timestamptz)'::regprocedure);
  a text := 'buyers as (';
  b text := 'kit as (';
begin
  if position('gift\_club\_' in d) > 0 then return; end if; -- already patched
  if (length(d) - length(replace(d, a, ''))) / length(a) <> 1 or (length(d) - length(replace(d, b, ''))) / length(b) <> 1 then
    raise exception 'broadcast_audience has changed: patch it by hand';
  end if;
  d := replace(d, a, 'buyers_paid as (');
  d := replace(d, b, $new$buyers as (
  -- NEW 2026-12-22: a Mothers Club family counts as an owner of the Starter band she has.
  select z.email, bool_or(z.owns_sprouts) as owns_sprouts, bool_or(z.owns_seedlings) as owns_seedlings
  from (
    select p.email, p.owns_sprouts, p.owns_seedlings from buyers_paid p
    union all
    select lower(trim(g.email)), g.band = 'sprouts', g.band = 'seedlings'
    from public.starter_deliveries g
    where g.stripe_checkout_session_id like 'gift\_club\_%'
       -- or she joined the list on the club page and already had a free or ESA Starter
       or exists (select 1 from public.waitlist_signups c where c.source = 'mothers_club' and lower(trim(c.email)) = lower(trim(g.email)))
  ) z
  group by 1
),
kit as ($new$);
  execute d;
end
$patch$;
