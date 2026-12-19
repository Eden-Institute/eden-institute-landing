-- YouTube's link scanner counted as people (Lane 2, 2026-12-19, Camila's L2 tap "Mark link scanners as bots").
--
-- Every YouTube upload makes a machine visit each link in the video's description within seconds of publishing
-- (memory r_youtube_link_scanner_counts_as_visits, found 12/14). It runs a real browser, so the user-agent test
-- below never catches it, and it even "clicks" the main button (8 clicks in 30 days: starter-hero-buy,
-- podcasts-hero-join). Live data, 30 days to 2026-12-19:
--   * 333 page views tagged utm_source=youtube; NOT ONE had a youtube.com referrer (ever: 0).
--   * 257 carried a referrer YouTube never sends: our own site (203), www.instagram.com (48), dashboard.stripe.com,
--     www.google.com, www.lulu.com (2 each). 257 different visitors, 0 of them viewed a second page, 0 signed up.
--   * 5 of the 8 Starter "buy" clicks this month were this scanner, so the Starter funnel read 3x too high.
-- A real click from YouTube arrives with a youtube.com referrer (desktop, via youtube.com/redirect) or none (the
-- app). So: utm_source=youtube WITH a referrer that is not YouTube = the scanner. Visits with NO referrer stay
-- human (some are the scanner too, but a real app click looks the same).
--
-- Bodies = the live functions (pg_get_functiondef, 2026-12-19, identical to 20260928200000 and 20261119144633)
-- with only the is_bot lines changed. create or replace keeps the existing grants.

create or replace function public.record_page_view(
  p_path text,
  p_referrer text default null::text,
  p_utm_source text default null::text,
  p_utm_medium text default null::text,
  p_utm_campaign text default null::text,
  p_utm_content text default null::text
)
returns void
language plpgsql
security definer
set search_path to 'public', 'extensions', 'pg_temp'
as $function$
declare
  v_headers jsonb;
  v_ua text; v_ip text; v_salt text; v_day text; v_hash text; v_path text; v_ref text; v_bot boolean;
begin
  begin
    v_headers := current_setting('request.headers', true)::jsonb;
  exception when others then
    v_headers := '{}'::jsonb;
  end;
  v_ua := coalesce(v_headers->>'user-agent', '');
  v_ip := split_part(coalesce(v_headers->>'x-forwarded-for', ''), ',', 1);

  v_path := left(split_part(split_part(coalesce(p_path,'/'),'?',1),'#',1), 300);
  if v_path = '' then v_path := '/'; end if;

  if coalesce(p_referrer,'') ~ '^https?://' then
    v_ref := left(regexp_replace(p_referrer, '^https?://([^/]+).*$', '\1'), 200);
  else
    v_ref := null;
  end if;

  v_bot := v_ua ~* '(bot|crawl|spider|slurp|bingpreview|facebookexternalhit|headless|monitor|lighthouse|preview|curl|wget|python-requests|axios|node-fetch|semrush|ahrefs|dataprovider)';

  -- YouTube link scanner (2026-12-19): tagged as coming from YouTube, but referred by a site YouTube never is.
  if lower(trim(coalesce(p_utm_source, ''))) = 'youtube'
     and v_ref is not null
     and v_ref !~* '(^|\.)youtube\.com$|^youtu\.be$' then
    v_bot := true;
  end if;

  v_day  := (now() at time zone 'America/Chicago')::date::text;
  select salt into v_salt from public.analytics_salt where id = 1;
  v_hash := left(encode(extensions.digest(v_ip || '|' || v_ua || '|' || coalesce(v_salt,'') || '|' || v_day, 'sha256'), 'hex'), 16);

  if (select count(*) from public.page_views
       where visitor_hash = v_hash and occurred_at > now() - interval '1 minute') >= 30 then
    return;
  end if;

  insert into public.page_views (path, referrer_host, utm_source, utm_medium, utm_campaign, utm_content, visitor_hash, is_bot)
  values (v_path, v_ref, left(p_utm_source,100), left(p_utm_medium,100), left(p_utm_campaign,100), left(p_utm_content,100), v_hash, coalesce(v_bot,false));
end;
$function$;

create or replace function public.record_cta_click(
  p_cta text,
  p_path text default null::text,
  p_lookup_key text default null::text,
  p_placement text default null::text
)
returns void
language plpgsql
security definer
set search_path to 'public', 'extensions', 'pg_temp'
as $function$
declare
  v_headers jsonb;
  v_ua text; v_ip text; v_salt text; v_day text; v_hash text;
  v_cta text; v_path text; v_key text; v_place text; v_bot boolean;
begin
  -- cta is required and capped; refuse empties rather than store junk rows.
  v_cta := left(trim(coalesce(p_cta, '')), 100);
  if v_cta = '' then
    return;
  end if;

  begin
    v_headers := current_setting('request.headers', true)::jsonb;
  exception when others then
    v_headers := '{}'::jsonb;
  end;
  v_ua := coalesce(v_headers->>'user-agent', '');
  v_ip := split_part(coalesce(v_headers->>'x-forwarded-for', ''), ',', 1);

  -- sanitize path: drop query/hash, cap length (same as record_page_view)
  v_path := left(split_part(split_part(coalesce(p_path,'/'),'?',1),'#',1), 300);
  if v_path = '' then v_path := '/'; end if;

  v_key := nullif(left(trim(coalesce(p_lookup_key, '')), 100), '');
  v_place := nullif(left(trim(coalesce(p_placement, '')), 50), '');

  v_bot := v_ua ~* '(bot|crawl|spider|slurp|bingpreview|facebookexternalhit|headless|monitor|lighthouse|preview|curl|wget|python-requests|axios|node-fetch|semrush|ahrefs|dataprovider)';

  v_day  := (now() at time zone 'America/Chicago')::date::text;
  select salt into v_salt from public.analytics_salt where id = 1;
  v_hash := left(encode(extensions.digest(v_ip || '|' || v_ua || '|' || coalesce(v_salt,'') || '|' || v_day, 'sha256'), 'hex'), 16);

  -- A click from a visitor whose page view was judged a bot in the last hour is a bot click too (2026-12-19: the
  -- YouTube link scanner "clicks" the main button). Same hash = same IP + user-agent + day as the page view.
  if not coalesce(v_bot, false) and exists (
       select 1 from public.page_views
        where visitor_hash = v_hash and is_bot and occurred_at > now() - interval '1 hour') then
    v_bot := true;
  end if;

  -- Soft flood cap (speed bump only: the hash changes with the user-agent).
  if (select count(*) from public.cta_events
       where visitor_hash = v_hash and occurred_at > now() - interval '1 minute') >= 60 then
    return;
  end if;

  insert into public.cta_events (cta, path, lookup_key, placement, visitor_hash, is_bot)
  values (v_cta, v_path, v_key, v_place, v_hash, coalesce(v_bot, false));
end;
$function$;

-- Backfill by the same rule (2026-12-19 read: 257 page views since 2026-11-20, 8 clicks). Rows are only re-flagged,
-- never deleted; to undo, set is_bot = false on the same rule.
update public.page_views
   set is_bot = true
 where not is_bot
   and lower(trim(coalesce(utm_source, ''))) = 'youtube'
   and referrer_host is not null
   and referrer_host !~* '(^|\.)youtube\.com$|^youtu\.be$';

update public.cta_events c
   set is_bot = true
 where not c.is_bot
   and exists (
     select 1 from public.page_views p
      where p.visitor_hash = c.visitor_hash
        and p.is_bot
        and lower(trim(coalesce(p.utm_source, ''))) = 'youtube'
        and p.occurred_at between c.occurred_at - interval '1 hour' and c.occurred_at);
