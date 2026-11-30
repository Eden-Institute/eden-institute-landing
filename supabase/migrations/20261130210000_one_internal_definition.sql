-- One internal / test definition across orders, payments and sign-ups
-- (marketing audit 2026-11-27, section 5, fix 5b). 2026-11-30, Lane 2.
--
-- BEFORE. Two rules that disagreed:
--   is_internal_email  (payments.is_internal, founder orders / revenue / funnel): hello@, hello+*@ and
--                      grammarswag@gmail.com only.
--   is_internal_tester (sign-up reports, weekly trends, lead feed, purchase tracks): any address on our
--                      own domain, any @example.com, and public.internal_testers.
-- So coliveira77@hotmail.com (a founder test account in internal_testers) was a tester for sign-ups
-- but a customer for revenue: its Sep 24 Seedlings set ($65.70) counted as a real sale. Camila's tap
-- 2026-11-30: "Yes, my test". And her personal Gmail (memory r_camila_personal_gmail, confirmed
-- 2026-09-10) was in neither.
--
-- AFTER.
--   1. public.is_internal_person(email): THE rule. Own domain, @example.com, or internal_testers.
--   2. is_internal_email and is_internal_tester both return exactly that, so every existing reader
--      (founder RPCs, payments trigger, views, digest windows) agrees without being rewritten.
--      is_internal_email becomes STABLE (it now reads a table). Nothing indexes it (the payments
--      partial index is on the is_internal column). It now reveals list membership, so anon and
--      authenticated lose EXECUTE on it; no client calls it, and every caller is SECURITY DEFINER
--      or service_role.
--   3. orders.is_internal: the person rule OR the order's own test markers (Stripe cs_test_ session,
--      raw.metadata.e2e_test, the founder TESTER code promo_1Ugo5e2NWfYbCZT8yqpFlMy0), set by a
--      BEFORE trigger and backfilled. Every order trigger fires only on INSERT or UPDATE OF
--      status / shipped_at / delivered_at, so the backfill sends nothing.
--   4. payments.is_internal backfilled with the new rule (only ever turned ON here; the insert
--      trigger already defers to a caller's own choice).
--   5. the.barefoot.hippie7@gmail.com added to internal_testers.
-- Nothing is deleted.

insert into public.internal_testers (email, note) values
  ('the.barefoot.hippie7@gmail.com', 'founder personal Gmail (confirmed 2026-09-10)')
on conflict (email) do nothing;

create or replace function public.is_internal_person(p_email text)
returns boolean
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
  select case
    when p_email is null or btrim(p_email) = '' then false
    else lower(btrim(p_email)) like '%@edeninstitute.health'
      or lower(btrim(p_email)) like '%@example.com'
      or exists (select 1 from public.internal_testers t where lower(t.email) = lower(btrim(p_email)))
  end
$function$;

revoke execute on function public.is_internal_person(text) from public, anon, authenticated;
grant execute on function public.is_internal_person(text) to service_role;

comment on function public.is_internal_person(text) is
  'THE internal / test person rule (fix 5b, 2026-11-30): any @edeninstitute.health address, any @example.com, or public.internal_testers. is_internal_email and is_internal_tester both return this.';

create or replace function public.is_internal_email(p_email text)
returns boolean
language sql
stable
set search_path to 'pg_catalog', 'public'
as $function$
  select public.is_internal_person(p_email)
$function$;

revoke execute on function public.is_internal_email(text) from public, anon, authenticated;
grant execute on function public.is_internal_email(text) to service_role;

create or replace function public.is_internal_tester(p_email text)
returns boolean
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
  select public.is_internal_person(p_email)
$function$;

alter table public.orders add column if not exists is_internal boolean not null default false;

comment on column public.orders.is_internal is
  'Test or internal order (fix 5b, 2026-11-30): is_internal_person(customer_email), a Stripe cs_test_ session, raw.metadata.e2e_test, or the founder TESTER promotion code. Set by orders_set_internal_trg.';

create or replace function public.orders_is_internal(p_email text, p_session text, p_raw jsonb)
returns boolean
language sql
stable
set search_path to 'pg_catalog', 'public'
as $function$
  select public.is_internal_person(p_email)
    or coalesce(p_session, '') like 'cs\_test\_%'
    or coalesce(p_raw->'metadata'->>'e2e_test', '') = 'true'
    or coalesce(p_raw->'discounts', '[]'::jsonb) @> '[{"promotion_code":"promo_1Ugo5e2NWfYbCZT8yqpFlMy0"}]'::jsonb
$function$;

revoke execute on function public.orders_is_internal(text, text, jsonb) from public, anon, authenticated;
grant execute on function public.orders_is_internal(text, text, jsonb) to service_role;

create or replace function public.orders_set_internal()
returns trigger
language plpgsql
set search_path to 'pg_catalog', 'public'
as $function$
begin
  new.is_internal := public.orders_is_internal(new.customer_email, new.stripe_checkout_session_id, new.raw);
  return new;
end;
$function$;

revoke execute on function public.orders_set_internal() from public, anon, authenticated;

drop trigger if exists orders_set_internal_trg on public.orders;
create trigger orders_set_internal_trg
  before insert or update of customer_email, stripe_checkout_session_id, raw on public.orders
  for each row execute function public.orders_set_internal();

update public.orders
   set is_internal = public.orders_is_internal(customer_email, stripe_checkout_session_id, raw)
 where is_internal is distinct from public.orders_is_internal(customer_email, stripe_checkout_session_id, raw);

update public.payments
   set is_internal = true
 where is_internal = false
   and public.is_internal_person(customer_email);
