-- YouTube link scanner, part 2: the hits that arrive with NO referrer (Lane 2, 2026-12-19, Camila's L2 tap
-- "Catch the rest of the scanner"). Part 1 (20261219160000, #977) flagged youtube-tagged hits whose referrer is not
-- YouTube. Hits with no referrer stayed human because a real tap in the YouTube app also has none.
--
-- Live data, 30 days to 2026-12-19 ~12:00 CT: 98 youtube-tagged views with no referrer. 66 of them came with 5 or more
-- hits on the SAME video's links (same utm_campaign, any referrer) in the 60 seconds before; those bursts average about
-- 23 hits a video. Their visitors that saw other pages crawled the description list (/apothecary /assessment /books
-- /podcast). 0 YouTube sign-ups in 30 days. The 5 clicks they made were the scanner's usual: podcasts-hero-join x3,
-- starter-hero-buy x2. The other 32 (fewer than 5 same-video hits in the minute before) stay human.
--
-- What it can get wrong: a real person who taps a link within a minute of 5 scanner hits on the same video (i.e. in the
-- first minute after a video goes up) is counted as a bot. Accepted: YouTube sends ~0 real visitors today.
--
-- Body = record_page_view exactly as 20261219160000 left it, plus the block marked "second rule". record_cta_click is
-- unchanged: it already marks a click as a bot when the same visitor had a bot page view in the last hour.
-- create or replace keeps the grants. The burst count runs only for youtube-tagged hits with no referrer.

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
end;
$function$;

-- Backfill by the same rule (2026-12-19 read: 66 page views since 2026-12-09, 5 clicks). The burst count does not
-- depend on is_bot, so flagging one row never changes another row's count. Re-flag only; never delete.
update public.page_views n
   set is_bot = true
 where not n.is_bot
   and lower(trim(coalesce(n.utm_source, ''))) = 'youtube'
   and n.referrer_host is null
   and (select count(*) from public.page_views b
         where lower(trim(coalesce(b.utm_source, ''))) = 'youtube'
           and b.utm_campaign is not distinct from n.utm_campaign
           and b.id <> n.id
           and b.occurred_at between n.occurred_at - interval '60 seconds' and n.occurred_at) >= 5;

update public.cta_events c
   set is_bot = true
 where not c.is_bot
   and exists (
     select 1 from public.page_views p
      where p.visitor_hash = c.visitor_hash
        and p.is_bot
        and lower(trim(coalesce(p.utm_source, ''))) = 'youtube'
        and p.referrer_host is null
        and p.occurred_at between c.occurred_at - interval '1 hour' and c.occurred_at);
