-- 2026-12-05 (Lane 2): South Carolina ESTF joins the ESA invoice rail.
-- Camila's go (Lane 4 chat ~15:5x CT, relayed): "Tell Lane 2 to go ahead with SC and wording"; her 14:40 review-page
-- pick: build it as planned, and the invoice names the program. Plan: Lane 4 ESA_All_States_Approval_Tracker.md sec. 8a.
-- SC approved Eden's Table 2026-12-01; ClassWallet SC-ESTF link confirmed 2026-12-04.
--
-- Two state lists only (read live 2026-12-05): the esa_invoices_state_check constraint and esa_next_invoice_number().
-- The function keeps the live search_path ('public', 'pg_temp', set by 20260915100000_audit_hardening) and its grants.
-- Numbers: ET-SC-2026-NNN (counters are per state + year, so SC starts at 001).

alter table public.esa_invoices drop constraint if exists esa_invoices_state_check;
alter table public.esa_invoices
  add constraint esa_invoices_state_check check (state in ('AZ', 'AR', 'AL', 'NH', 'SC'));

create or replace function public.esa_next_invoice_number(p_state text, p_year integer)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  n integer;
begin
  if p_state not in ('AZ', 'AR', 'AL', 'NH', 'SC') then
    raise exception 'esa_next_invoice_number: unsupported state %', p_state;
  end if;
  insert into public.esa_invoice_counters as c (state, year, last_no)
  values (p_state, p_year, 1)
  on conflict (state, year) do update set last_no = c.last_no + 1
  returning c.last_no into n;
  return format('ET-%s-%s-%s', p_state, p_year, lpad(n::text, 3, '0'));
end;
$$;
revoke all on function public.esa_next_invoice_number(text, integer) from public, anon, authenticated;
grant execute on function public.esa_next_invoice_number(text, integer) to service_role;
