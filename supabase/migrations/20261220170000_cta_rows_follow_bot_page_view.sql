-- Button rows written just BEFORE their own bot page view (Lane 2, 2026-12-20, Camila's L2 tap "Fix the scanner row
-- now"). record_cta_seen (#985) and record_cta_click (#977) mark a row as a bot when the same visitor already has a bot
-- page view in the last hour. That only works when the page view comes first. On 12/19 at 18:00:25 CT the YouTube
-- scanner's 'saw the buy button' row on /starter landed 11 ms BEFORE its page view, so it was stored as a person: the
-- only "human" cta_seen row there is (the first read of #985 on 12/20 found it).
--
-- Fix, from the other side: when record_page_view stores a bot view, it relabels that visitor's cta_seen and
-- cta_events rows from the last 60 seconds. Body = record_page_view exactly as 20261219190000 left it, plus the block
-- marked "Relabel". Both updates run only for a bot view (~110 a day) and use the existing (visitor_hash, occurred_at)
-- indexes (cta_seen_hash_idx, cta_events_hash_recent_idx). create or replace keeps the grants. Re-flag only, never delete.
--
-- What it does not close: when both requests are in flight in the same few milliseconds, neither transaction sees the
-- other's row (READ COMMITTED), and the button row stays "human". Reads of cta_seen/cta_events therefore keep the
-- query-time rule: drop a row whose visitor has a bot page view within 60 seconds after it (the backfill below).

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

  -- YouTube link scanner with NO referrer (2026-12-19, second rule): part of a burst on one video's links. The scanner
  -- loads every link in a new video's description within about a minute (about 23 hits per video); a person tapping
  -- one link does not come with 5 other loads of the same video's links in the minute before.
  if not coalesce(v_bot, false)
     and lower(trim(coalesce(p_utm_source, ''))) = 'youtube'
     and v_ref is null
     and (select count(*) from public.page_views b
           where lower(trim(coalesce(b.utm_source, ''))) = 'youtube'
             and b.utm_campaign is not distinct from left(p_utm_campaign, 100)
             and b.occurred_at > now() - interval '60 seconds') >= 5 then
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

  -- Relabel (2026-12-20): a button row can land a few milliseconds BEFORE its own page view, so it could not inherit
  -- this bot label when it was written. When this view is a bot, the same visitor's button rows from the last 60
  -- seconds are a bot too.
  if coalesce(v_bot, false) then
    update public.cta_seen set is_bot = true
     where visitor_hash = v_hash and not is_bot and occurred_at > now() - interval '60 seconds';
    update public.cta_events set is_bot = true
     where visitor_hash = v_hash and not is_bot and occurred_at > now() - interval '60 seconds';
  end if;
end;
$function$;

-- Backfill by the same rule: a button row whose visitor has a bot page view within the 60 seconds after it.
-- Read 2026-12-20: 1 cta_seen row, 0 cta_events rows.
update public.cta_seen s
   set is_bot = true
 where not s.is_bot
   and exists (
     select 1 from public.page_views p
      where p.visitor_hash = s.visitor_hash
        and p.is_bot
        and p.occurred_at between s.occurred_at and s.occurred_at + interval '60 seconds');

update public.cta_events c
   set is_bot = true
 where not c.is_bot
   and exists (
     select 1 from public.page_views p
      where p.visitor_hash = c.visitor_hash
        and p.is_bot
        and p.occurred_at between c.occurred_at and c.occurred_at + interval '60 seconds');
