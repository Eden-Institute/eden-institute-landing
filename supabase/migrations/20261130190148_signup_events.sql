-- Every sign-up, not only the first per funnel (marketing audit 2026-11-27, section 5, fix 2).
-- 2026-11-30, Lane 2.
--
-- WHY. waitlist_signups is unique on (email, entry_funnel) and a repeat sign-up is a no-op there.
-- Sprouts, Seedlings, Advent and Back to Eden Ch1 share the edens_table funnel, so a family's second
-- offer, and the channel that brought them back, were never recorded. resend-waitlist now writes one
-- append-only row here for EVERY accepted sign-up (_shared/signup-events.ts), best effort: a failed
-- insert is logged and never blocks a sign-up. waitlist_signups is unchanged and stays the list.
--
-- new_signup: true = this sign-up created the waitlist_signups row; false = the family was already on
-- that list; null = unknown (quiz funnel rows are owned by the quiz_completions trigger, or the list
-- save failed). attr_last_* = the last marked touch, same names and sanitizer as orders.attr_last_*.
--
-- No backfill: history before today exists only as the one waitlist_signups row per funnel.
-- Private: RLS on with no policy, nothing for anon / authenticated, service_role reads and inserts.

create table if not exists public.signup_events (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  email text not null,
  entry_funnel public.entry_funnel not null,
  source text,
  waitlist_signup_id uuid references public.waitlist_signups(id) on delete set null,
  new_signup boolean,
  source_url text,
  referrer text,
  utm_source text,
  utm_medium text,
  utm_campaign text,
  utm_term text,
  utm_content text,
  attr_last_utm_source text,
  attr_last_utm_medium text,
  attr_last_utm_campaign text,
  attr_last_utm_content text,
  attr_last_utm_term text,
  attr_last_referrer text,
  attr_last_source_url text,
  attr_last_click text,
  heard_about text
);

create index if not exists signup_events_created_at_idx on public.signup_events (created_at desc);
create index if not exists signup_events_email_idx on public.signup_events (email);
create index if not exists signup_events_waitlist_signup_id_idx on public.signup_events (waitlist_signup_id);

comment on table public.signup_events is
  'One append-only row per accepted sign-up (resend-waitlist), never deduplicated. waitlist_signups stays one row per (email, funnel). Audit sec 5 fix 2, 2026-11-30.';

alter table public.signup_events enable row level security;
revoke all on table public.signup_events from anon, authenticated;
grant select, insert on table public.signup_events to service_role;
