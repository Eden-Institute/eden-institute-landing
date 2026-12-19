-- "Saw the buy button" (Lane 2, 2026-12-19, Camila's L2 tap "Measure 'saw the button'").
--
-- WHY. 30 days to 12/19: 40 real visitors on the Starter pages, 21 of them clicked nothing and left, 0 sales. We cannot
-- tell whether they ever SAW the $39 button (on a 390x844 phone it starts at 727px, the bottom of the first screen) or
-- saw it and left, so no conversion fix can be chosen from data. This records one row the first time a visitor's
-- screen shows at least half of the button.
--
-- WHY A TABLE OF ITS OWN, not cta_events. The 8 AM digest's "Should not be zero" watch for Starter + book button clicks
-- counts EVERY cta_events row on /starter (notify-founder-digest/index.ts, shop_clicks). A "seen" row there would reset
-- that clock on every visit and the alarm could never fire again: a blind check. Nothing else reads cta_seen.
--
-- Same rules as record_cta_click: cookieless (the daily salted hash, nothing identifying stored), user-agent bots and
-- visitors whose page view was judged a bot in the last hour (the YouTube link scanner, #977/#983) are stored with
-- is_bot = true. At most one row per visitor, button and page per day; only /starter* and /fpea* paths; per-visitor cap.
-- Grants follow src/test/newTableGrants.test.ts and 20261117225940_client_error_reports.sql: private table, no client
-- access, service_role reads; the writer function is the only way in.

create table if not exists public.cta_seen (
  id bigint generated always as identity primary key,
  occurred_at timestamptz not null default now(),
  cta text not null,
  path text not null,
  visitor_hash text not null,
  is_bot boolean not null default false
);

create index if not exists cta_seen_cta_occurred_idx on public.cta_seen (cta, occurred_at desc);
create index if not exists cta_seen_hash_idx on public.cta_seen (visitor_hash, occurred_at desc);
create index if not exists cta_seen_occurred_idx on public.cta_seen (occurred_at desc);
-- One row per visitor, button and page. The visitor hash already changes every day (it includes the Chicago date), so
-- this is one row per day, enforced by the database rather than by a look-then-insert race.
create unique index if not exists cta_seen_once_idx on public.cta_seen (visitor_hash, cta, path);

alter table public.cta_seen enable row level security;
revoke all on table public.cta_seen from anon, authenticated;
revoke all on sequence public.cta_seen_id_seq from anon, authenticated;
grant select on table public.cta_seen to service_role;

create or replace function public.record_cta_seen(p_cta text, p_path text default null::text)
returns void
language plpgsql
security definer
set search_path to 'public', 'extensions', 'pg_temp'
as $function$
declare
  v_headers jsonb;
  v_ua text; v_ip text; v_salt text; v_day text; v_hash text;
  v_cta text; v_path text; v_bot boolean;
begin
  -- Button names are our own data-cta values: lowercase, digits and dashes. Anything else is refused.
  v_cta := coalesce(p_cta, '');
  if v_cta !~ '^[a-z0-9-]{1,60}$' then
    return;
  end if;

  begin
    v_headers := current_setting('request.headers', true)::jsonb;
  exception when others then
    v_headers := '{}'::jsonb;
  end;
  v_ua := coalesce(v_headers->>'user-agent', '');
  v_ip := split_part(coalesce(v_headers->>'x-forwarded-for', ''), ',', 1);

  -- Path only, as record_cta_click stores it. Only the pages that carry the Starter buy box are accepted (/starter,
  -- /starter/seedlings, /fpea), so a caller with the public key cannot fill the table with made-up pages.
  v_path := left(split_part(split_part(coalesce(p_path,'/'),'?',1),'#',1), 300);
  if v_path !~ '^/(starter|fpea)(/[a-z0-9-]*)*/?$' then
    return;
  end if;

  v_bot := v_ua ~* '(bot|crawl|spider|slurp|bingpreview|facebookexternalhit|headless|monitor|lighthouse|preview|curl|wget|python-requests|axios|node-fetch|semrush|ahrefs|dataprovider)';

  v_day  := (now() at time zone 'America/Chicago')::date::text;
  select salt into v_salt from public.analytics_salt where id = 1;
  v_hash := left(encode(extensions.digest(v_ip || '|' || v_ua || '|' || coalesce(v_salt,'') || '|' || v_day, 'sha256'), 'hex'), 16);

  if not coalesce(v_bot, false) and exists (
       select 1 from public.page_views
        where visitor_hash = v_hash and is_bot and occurred_at > now() - interval '1 hour') then
    v_bot := true;
  end if;

  -- Per-visitor flood cap (a speed bump: the hash changes with the user-agent). Per visitor, not site-wide, so one
  -- caller cannot use up the room and silently drop everyone else's rows.
  if (select count(*) from public.cta_seen
       where visitor_hash = v_hash and occurred_at > now() - interval '1 hour') >= 20 then
    return;
  end if;

  -- One row per visitor, button and page per day: the unique index decides (the hash itself changes daily).
  insert into public.cta_seen (cta, path, visitor_hash, is_bot)
  values (v_cta, v_path, v_hash, coalesce(v_bot, false))
  on conflict (visitor_hash, cta, path) do nothing;
end;
$function$;

revoke execute on function public.record_cta_seen(text, text) from public, anon, authenticated;
grant execute on function public.record_cta_seen(text, text) to anon, authenticated, service_role;
