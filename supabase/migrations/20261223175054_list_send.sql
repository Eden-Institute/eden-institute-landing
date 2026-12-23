-- 2026-12-23 (Lane 2, Camila: "Yes, build it now"): list emails leave Resend Broadcasts for our own sender, so the
-- $40 Marketing plan can end. Resend allows newsletters through /emails with consent and an unsubscribe link.
-- Used only by the edge function list-send. Nothing here mails anyone: rows start as drafts.
--
-- One row per email, one per batch of up to 100 people, one per person. A batch is frozen when it is first claimed,
-- so a retry carries the same people and the same Resend Idempotency-Key and can never send twice.
create table if not exists public.list_sends (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  subject text not null,
  html text not null,
  html_sha256 text not null,
  campaign text not null,
  content text not null,
  audience text not null,
  topic text not null,
  topic_id text not null,
  status text not null default 'draft' check (status in ('draft', 'scheduled', 'sending', 'sent', 'held', 'canceled')),
  proofed_sha256 text,
  proofed_at timestamptz,
  scheduled_at timestamptz,
  expected_count integer,
  recipient_count integer,
  started_at timestamptz,
  finished_at timestamptz,
  held_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.list_send_batches (
  send_id uuid not null references public.list_sends(id) on delete restrict,
  batch_no integer not null,
  status text not null default 'pending' check (status in ('pending', 'sending', 'sent', 'unknown')),
  attempts integer not null default 0,
  refusals integer not null default 0,
  first_claimed_at timestamptz,
  claimed_at timestamptz,
  sent_at timestamptz,
  last_error text,
  primary key (send_id, batch_no)
);

create table if not exists public.list_send_recipients (
  send_id uuid not null,
  email text not null,
  first_name text,
  batch_no integer not null,
  status text not null default 'pending' check (status in ('pending', 'sent', 'skipped', 'unknown')),
  resend_email_id text,
  sent_at timestamptz,
  primary key (send_id, email),
  foreign key (send_id, batch_no) references public.list_send_batches(send_id, batch_no) on delete restrict
);
create index if not exists list_send_recipients_batch_idx on public.list_send_recipients (send_id, batch_no);

alter table public.list_sends enable row level security;
alter table public.list_send_batches enable row level security;
alter table public.list_send_recipients enable row level security;
revoke all on public.list_sends, public.list_send_batches, public.list_send_recipients from public, anon, authenticated;
grant select, insert, update on public.list_sends, public.list_send_batches, public.list_send_recipients to service_role;

-- Who a list email goes to right now: the same audience a Broadcast used, less anyone who unticked its topic on
-- Resend's preference page. The founder's own copy always stays (2026-10-16 rule in broadcast_audience).
create or replace function public.list_send_audience(p_audience text, p_topic_id text)
returns table(email text, first_name text)
language sql stable security definer set search_path to 'public', 'pg_temp'
as $$
  select a.email, max(a.first_name)
  from public.broadcast_audience(p_audience, now()) a
  -- One address Resend rejects fails its whole batch of 100, so anything doubtful stays out.
  where a.email ~ '^[a-z0-9!#$%&''*+/=?^_`{|}~-]+(\.[a-z0-9!#$%&''*+/=?^_`{|}~-]+)*@([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$'
    and a.email !~ '[@.](example\.(com|org|net)|test\.com|test|invalid|localhost|example)$'
    and (
      exists (select 1 from public.app_settings s where lower(trim(s.founder_email)) = a.email)
      or not exists (
        select 1 from public.email_topic_preferences t
        where lower(trim(t.email)) = a.email and t.topic_id = p_topic_id and t.subscription = 'opt_out'
      )
    )
  group by a.email;
$$;

create or replace function public.list_send_count(p_audience text, p_topic_id text)
returns integer language sql stable security definer set search_path to 'public', 'pg_temp'
as $$ select count(*)::int from public.list_send_audience(p_audience, p_topic_id); $$;

-- Start one due email: take the list as it is this minute, split it into batches of 100, and mark it sending.
-- Holds it instead (and mails nobody) when it is over 6 hours late, or the list is under half or over double the
-- size it was when it was scheduled. Returns the new status, or null when there was nothing to start.
create or replace function public.list_send_start(p_send uuid)
returns text language plpgsql security definer set search_path to 'public', 'pg_temp'
as $$
declare
  s public.list_sends;
  n integer := 0;
  why text;
begin
  select * into s from public.list_sends where id = p_send for update;
  if not found or s.status <> 'scheduled' or s.scheduled_at is null or s.scheduled_at > now() then return null; end if;

  if s.scheduled_at < now() - interval '6 hours' then
    why := 'it was over 6 hours late, so it was not sent at an odd hour';
  else
    -- Read once: the audience is the slow part, and the API allows 8 seconds.
    create temp table _list_send_snap on commit drop as
      select a.email, a.first_name, ((row_number() over (order by a.email)) - 1)::int / 100 as batch_no
      from public.list_send_audience(s.audience, s.topic_id) a;
    select count(*) into n from _list_send_snap;
    if n < 1 then why := 'its list came back empty';
    elsif s.expected_count is null or n < s.expected_count / 2.0 or n > greatest(s.expected_count * 2, 20) then
      why := format('its list has %s people now and had %s when it was scheduled', n, coalesce(s.expected_count::text, 'an unknown number'));
    end if;
  end if;
  if why is not null then
    drop table if exists _list_send_snap;
    update public.list_sends set status = 'held', held_reason = why, updated_at = now() where id = p_send;
    return 'held';
  end if;

  insert into public.list_send_batches (send_id, batch_no) select distinct p_send, x.batch_no from _list_send_snap x;
  insert into public.list_send_recipients (send_id, email, first_name, batch_no)
    select p_send, x.email, x.first_name, x.batch_no from _list_send_snap x;
  drop table _list_send_snap;
  update public.list_sends set status = 'sending', started_at = now(), recipient_count = n, updated_at = now() where id = p_send;
  return 'sending';
end;
$$;

-- Hand out one batch. New batches first drop anyone who opted out since the list was taken; once an email has been
-- going for 30 minutes (it was held, say), anyone no longer in its audience is dropped too. A batch whose sender
-- died is handed out again after 10 minutes, unchanged. Past 23 hours Resend no longer recognizes its key, so it is
-- marked unknown and never sent again.
create or replace function public.list_send_claim(p_send uuid)
returns table(batch_no integer, refusals integer, email text, first_name text)
language plpgsql security definer set search_path to 'public', 'pg_temp'
as $$
#variable_conflict use_column
declare
  b public.list_send_batches;
  s public.list_sends;
begin
  -- FOR SHARE: a cancel or hold waits for this claim, and a claim made after it sees the new status.
  select * into s from public.list_sends x where x.id = p_send and x.status = 'sending' for share;
  if not found then return; end if;

  update public.list_send_recipients r set status = 'unknown'
    from public.list_send_batches x
    where x.send_id = p_send and x.status = 'sending' and x.first_claimed_at < now() - interval '23 hours'
      and r.send_id = x.send_id and r.batch_no = x.batch_no and r.status = 'pending';
  update public.list_send_batches x set status = 'unknown'
    where x.send_id = p_send and x.status = 'sending' and x.first_claimed_at < now() - interval '23 hours';

  loop
    select * into b from public.list_send_batches x
      where x.send_id = p_send
        and (x.status = 'pending' or (x.status = 'sending' and (x.claimed_at is null or x.claimed_at < now() - interval '10 minutes')))
      order by x.batch_no limit 1 for update skip locked;
    if not found then return; end if;

    if b.status = 'pending' then
      update public.list_send_recipients r set status = 'skipped'
        where r.send_id = p_send and r.batch_no = b.batch_no and r.status = 'pending'
          and not exists (select 1 from public.app_settings a where lower(trim(a.founder_email)) = r.email)
          and public.email_send_blocked(r.email, 'homeschool', null);
      if s.started_at < now() - interval '30 minutes' then
        update public.list_send_recipients r set status = 'skipped'
          where r.send_id = p_send and r.batch_no = b.batch_no and r.status = 'pending'
            and r.email not in (select a.email from public.list_send_audience(s.audience, s.topic_id) a);
      end if;
    end if;
    if exists (select 1 from public.list_send_recipients r where r.send_id = p_send and r.batch_no = b.batch_no and r.status = 'pending') then
      exit;
    end if;
    update public.list_send_batches x set status = 'sent', sent_at = now() where x.send_id = p_send and x.batch_no = b.batch_no;
  end loop;

  update public.list_send_batches x
    set status = 'sending', attempts = x.attempts + 1, claimed_at = now(), first_claimed_at = coalesce(x.first_claimed_at, now())
    where x.send_id = p_send and x.batch_no = b.batch_no;
  return query select r.batch_no, b.refusals, r.email, r.first_name from public.list_send_recipients r
    where r.send_id = p_send and r.batch_no = b.batch_no and r.status = 'pending' order by r.email;
end;
$$;

-- Record what Resend answered for one batch.
--   sent     p_ids holds Resend's ids in the order the batch was handed out (by email)
--   refused  Resend certainly did not send it: free to try again with a fresh clock and a new key (refusals)
--   retry    unclear (timeout, 5xx): try again with the same key, keeping the 23-hour clock
create or replace function public.list_send_settle(p_send uuid, p_batch integer, p_result text, p_ids text[], p_error text)
returns void language plpgsql security definer set search_path to 'public', 'pg_temp'
as $$
begin
  if p_result = 'sent' then
    update public.list_send_recipients r set status = 'sent', sent_at = now(), resend_email_id = o.id
      from (select x.email, p_ids[(row_number() over (order by x.email))::int] as id
            from public.list_send_recipients x
            where x.send_id = p_send and x.batch_no = p_batch and x.status = 'pending') o
      where r.send_id = p_send and r.email = o.email;
    update public.list_send_batches set status = 'sent', sent_at = now(), last_error = null
      where send_id = p_send and batch_no = p_batch and status = 'sending';
  elsif p_result = 'refused' then
    -- Only a first try is certain: an earlier unclear try may have gone out, so its clock and key stay.
    update public.list_send_batches
      set status = case when attempts <= 1 then 'pending' else 'sending' end,
          first_claimed_at = case when attempts <= 1 then null else first_claimed_at end,
          attempts = case when attempts <= 1 then 0 else attempts end,
          refusals = case when attempts <= 1 then refusals + 1 else refusals end,
          claimed_at = null, last_error = p_error
      where send_id = p_send and batch_no = p_batch and status = 'sending';
  elsif p_result = 'retry' then
    update public.list_send_batches set claimed_at = null, last_error = p_error
      where send_id = p_send and batch_no = p_batch and status = 'sending';
  else
    raise exception 'unknown result %', p_result;
  end if;
end;
$$;

-- Take one person out of an email that has not reached them, so one bad address cannot block everyone after it.
-- Only while the email is on hold, and only from a group that has certainly not gone out.
create or replace function public.list_send_skip(p_send uuid, p_email text)
returns boolean language plpgsql security definer set search_path to 'public', 'pg_temp'
as $$
begin
  perform 1 from public.list_sends s where s.id = p_send and s.status = 'held' for update;
  if not found then return false; end if;
  update public.list_send_recipients r set status = 'skipped'
    from public.list_send_batches b
    where r.send_id = p_send and r.email = lower(trim(p_email)) and r.status = 'pending'
      and b.send_id = r.send_id and b.batch_no = r.batch_no and b.status = 'pending';
  return found;
end;
$$;

-- Close an email once no batch is waiting. Returns true when this call closed it.
create or replace function public.list_send_finish(p_send uuid)
returns boolean language plpgsql security definer set search_path to 'public', 'pg_temp'
as $$
begin
  update public.list_sends s set status = 'sent', finished_at = now(), updated_at = now()
    where s.id = p_send and s.status = 'sending'
      and not exists (select 1 from public.list_send_batches b where b.send_id = p_send and b.status in ('pending', 'sending'));
  return found;
end;
$$;

-- Counts for the status report.
create or replace function public.list_send_totals()
returns table(send_id uuid, pending bigint, sent bigint, skipped bigint, unknown bigint)
language sql stable security definer set search_path to 'public', 'pg_temp'
as $$
  select r.send_id, count(*) filter (where r.status = 'pending'), count(*) filter (where r.status = 'sent'),
         count(*) filter (where r.status = 'skipped'), count(*) filter (where r.status = 'unknown')
  from public.list_send_recipients r group by r.send_id;
$$;

revoke all on function public.list_send_audience(text, text), public.list_send_count(text, text), public.list_send_start(uuid),
  public.list_send_claim(uuid), public.list_send_settle(uuid, integer, text, text[], text), public.list_send_finish(uuid),
  public.list_send_skip(uuid, text),
  public.list_send_totals() from public, anon, authenticated;
grant execute on function public.list_send_audience(text, text), public.list_send_count(text, text), public.list_send_start(uuid),
  public.list_send_claim(uuid), public.list_send_settle(uuid, integer, text, text[], text), public.list_send_finish(uuid),
  public.list_send_skip(uuid, text),
  public.list_send_totals() to service_role;
