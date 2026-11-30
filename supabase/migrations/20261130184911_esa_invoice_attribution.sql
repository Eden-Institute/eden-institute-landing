-- Audit sec 5 fix 1b (2026-11-30): where an ESA family came from.
--
-- The /esa form now sends the same first-touch / last-touch attribution every card checkout sends.
-- esa-invoice stores it on each invoice row as a flat attr_* map (_shared/esa-invoice-issue.ts
-- invoiceAttribution), and esa-fulfil copies it onto the payments ledger row and the print order's
-- attr_* / attr_last_* columns once ClassWallet or Odyssey pays (_shared/esa-fulfil.ts stampEsaAttribution).
--
-- 1. A nullable jsonb column. Existing rows stay NULL (no backfill: nothing was recorded for them).
-- 2. esa_insert_pending_invoice copies p_row->'attribution' when it is a JSON object, else NULL.
--    The rest of the function body is byte-for-byte the live definition read 2026-11-30.
-- Safe in either deploy order: the old function ignores the new key, and every esa_invoices read in
-- the edge functions is select=*, so nothing breaks before or after the column exists.

alter table public.esa_invoices add column if not exists attribution jsonb;

comment on column public.esa_invoices.attribution is
  'Where the family came from: flat attr_* map (first touch, Google click ids, last marked touch) sent by the /esa form. NULL when none, and on every invoice before 2026-11-30.';

CREATE OR REPLACE FUNCTION public.esa_insert_pending_invoice(p_row jsonb, p_test_number text DEFAULT NULL::text)
 RETURNS TABLE(id uuid, invoice_number text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_is_test boolean := coalesce((p_row->>'is_test')::boolean, false);
  v_state   text := p_row->>'state';
  v_date    date := (p_row->>'invoice_date')::date;
  v_number  text;
begin
  if v_is_test then
    if p_test_number is null or p_test_number not like 'ET-TEST-%' then
      raise exception 'esa_insert_pending_invoice: a test invoice needs an ET-TEST- number';
    end if;
    v_number := p_test_number;
  else
    v_number := public.esa_next_invoice_number(v_state, extract(year from v_date)::integer);
  end if;

  return query
  insert into public.esa_invoices as i (
    invoice_number, submission_id, is_test, state, invoice_date, second_date, parent_name,
    student_name, family_email, ship_to, ship_address, phone, items, subtotal_cents, fee_cents,
    total_cents, status, attribution
  ) values (
    v_number,
    (p_row->>'submission_id')::uuid,
    v_is_test,
    v_state,
    v_date,
    nullif(p_row->>'second_date', '')::date,
    p_row->>'parent_name',
    p_row->>'student_name',
    p_row->>'family_email',
    p_row->>'ship_to',
    case when jsonb_typeof(p_row->'ship_address') = 'object' then p_row->'ship_address' end,
    nullif(p_row->>'phone', ''),
    p_row->'items',
    (p_row->>'subtotal_cents')::integer,
    coalesce((p_row->>'fee_cents')::integer, 0),
    (p_row->>'total_cents')::integer,
    'pending',
    case when jsonb_typeof(p_row->'attribution') = 'object' then p_row->'attribution' end
  )
  returning i.id, i.invoice_number;
end;
$function$;
