-- 2026-12-23 (Lane 2, Camila: "Start tonight", "Herb activity only"): list-send can mail the weekly herb activity
-- list. That list is its own audience, read straight from the 'herb_activity' sign-ups, with its own unsubscribe
-- list of the same name. Three functions from 20261223175054_list_send.sql are replaced; every Friday or one-off
-- email (any other audience) behaves exactly as before.
--
--   list_send_audience  a 'herb_activity' branch. public.broadcast_audience is NOT touched and never learns the name,
--                       so broadcast-stage cannot stage it and no Friday audience can ever contain these sign-ups.
--   list_send_start     the "list halved or doubled" hold is skipped for this audience: it starts near zero and is
--                       meant to grow between the day an email is scheduled and the Monday it goes. An empty list
--                       and "over 6 hours late" still hold it.
--   list_send_claim     the opt-out re-check follows the email's own list. Before this it always asked about
--                       'homeschool', so a family who left the herb list would still have been mailed, and one who
--                       left only the Friday list would have lost the herb email.
--
-- Who is on the herb list: every 'herb_activity' sign-up whose address Resend will take, less internal testers and
-- our own and test addresses, less anyone public.email_send_blocked stops for list 'herb_activity' as of their
-- LATEST sign-up (signup_events keeps one row per sign-up; waitlist_signups keeps only the first). So a family who
-- left this list and signs up again comes back; a hard bounce or spam complaint never does; and leaving the Friday
-- list ('homeschool') or a podcast list changes nothing here. The founder's own copy is always added.

create or replace function public.list_send_audience(p_audience text, p_topic_id text)
returns table(email text, first_name text)
language plpgsql stable security definer set search_path to 'public', 'pg_temp'
as $$
#variable_conflict use_column
begin
  if p_audience = 'herb_activity' then
    return query
      with h as (
        select lower(trim(w.email)) as email, nullif(trim(w.first_name), '') as first_name,
               greatest(w.created_at, coalesce((
                 select max(e.created_at) from public.signup_events e
                 where lower(trim(e.email)) = lower(trim(w.email)) and e.entry_funnel::text = 'herb_activity'), w.created_at)) as last_signup
        from public.waitlist_signups w
        where w.entry_funnel::text = 'herb_activity' and w.email is not null
      ),
      ok as (
        select h.email, max(h.first_name) as first_name
        from h
        where h.email ~ '^[a-z0-9!#$%&''*+/=?^_`{|}~-]+(\.[a-z0-9!#$%&''*+/=?^_`{|}~-]+)*@([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$'
          and h.email !~ '[@.](example\.(com|org|net)|test\.com|test|invalid|localhost|example)$'
          and h.email not like '%@edeninstitute.health'
          and h.email not in (select lower(trim(t.email)) from public.internal_testers t where t.email is not null)
          and not public.email_send_blocked(h.email, 'herb_activity', h.last_signup)
        group by h.email
      )
      select o.email, o.first_name from ok o
      union all
      select f.email, 'Camila'::text
      from (select distinct lower(trim(s.founder_email)) as email from public.app_settings s
            where nullif(trim(s.founder_email), '') is not null) f
      where not exists (select 1 from ok o where o.email = f.email);
    return;
  end if;

  return query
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
end;
$$;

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
    -- The herb activity list is new and grows week by week, so its size is not compared (2026-12-23).
    elsif s.audience <> 'herb_activity'
      and (s.expected_count is null or n < s.expected_count / 2.0 or n > greatest(s.expected_count * 2, 20)) then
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
      if s.audience = 'herb_activity' then
        -- Its own list (2026-12-23): anyone no longer in the herb audience is dropped, which covers a family who
        -- left the herb list since the list was taken and keeps one who left only the Friday list.
        update public.list_send_recipients r set status = 'skipped'
          where r.send_id = p_send and r.batch_no = b.batch_no and r.status = 'pending'
            and r.email not in (select a.email from public.list_send_audience(s.audience, s.topic_id) a);
      else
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

revoke all on function public.list_send_audience(text, text), public.list_send_start(uuid), public.list_send_claim(uuid)
  from public, anon, authenticated;
grant execute on function public.list_send_audience(text, text), public.list_send_start(uuid), public.list_send_claim(uuid)
  to service_role;
