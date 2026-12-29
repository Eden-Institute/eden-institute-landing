-- A second Starter follow-up, about 8 weeks after purchase (Camila 2026-12-29: "lead with the $39 and then
-- upsell in the emails"; "They sound right, build them").
--
--   starter_weeks10      pos 1 the rest of the year, + 35 days (rewritten email); pos 2 NEW, + 56 days
--   second_band_starter  pos 3 the same email, + 35 days; pos 4 NEW, + 56 days
--
-- ORDER MATTERS: deploy nurture-emails FIRST, then run this. The older sender ignores the position on
-- starter_weeks10, so it would send the week 5 email twice.
-- New Starter orders only: nobody already enrolled is touched, no backfill. Both functions are the live
-- definitions (pg_get_functiondef, 2026-12-29) with only the steps above added. Idempotent.

create or replace function public.purchase_track_offset(p_track text, p_pos smallint)
returns interval language sql immutable set search_path = public, pg_temp as $$
  select case p_track || ':' || p_pos
    when 'starter_weeks10:1'     then interval '35 days'
    when 'starter_weeks10:2'     then interval '56 days'
    when 'second_band_starter:1' then interval '1 day'
    when 'second_band_starter:2' then interval '14 days'
    when 'second_band_starter:3' then interval '35 days'
    when 'second_band_starter:4' then interval '56 days'
    when 'print_review:1'        then interval '28 days'
    when 'two_band_print:1'      then interval '1 day'
    when 'two_band_print:2'      then interval '14 days'
    when 'two_band_print:3'      then interval '28 days'
    when 'book_buyer:1'          then interval '1 day'
    when 'book_buyer:2'          then interval '7 days'
    when 'book_buyer:3'          then interval '14 days'
    when 'guide_buyer:1'         then interval '1 day'
    when 'guide_buyer:2'         then interval '4 days'
    when 'guide_buyer:3'         then interval '7 days'
  end
$$;

create or replace function public.purchase_track_enroll(p_order_id uuid, p_at timestamptz)
returns integer
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
  o public.orders%rowtype;
  v_email text; v_first text; v_key text; v_band text; v_other text;
  v_track text; v_steps smallint[]; v_delivery smallint[] := '{}';
  v_anchor timestamptz; v_n integer := 0; s smallint;
begin
  select * into o from public.orders where id = p_order_id;
  if not found then return 0; end if;
  if o.status::text in ('cancelled', 'refunded') then return 0; end if;
  -- 'no_payment_required' is a 100%-off promo, a legitimate free delivery (stripe-webhook).
  if coalesce(o.payment_status, '') not in ('paid', 'no_payment_required') then return 0; end if;
  v_email := lower(btrim(coalesce(o.customer_email, '')));
  if v_email = '' or v_email = 'hello@edeninstitute.health' then return 0; end if;
  if o.raw->'metadata'->>'e2e_test' is not null then return 0; end if;
  if public.is_internal_tester(v_email) then return 0; end if;

  v_key := coalesce(o.lookup_key, '');
  v_band := public.purchase_track_band(v_key);
  v_other := case v_band when 'sprouts' then 'seedlings' when 'seedlings' then 'sprouts' end;

  if v_key in ('sprouts_starter_unit', 'seedlings_starter_unit') then
    if public.purchase_track_owns_band(v_email, v_other, o.id) then
      v_track := 'second_band_starter'; v_steps := '{1,2,3,4}';
    else
      v_track := 'starter_weeks10'; v_steps := '{1,2}';
    end if;
  elsif v_key in ('sprouts_print_set', 'seedlings_print_set', 'both_bands_print_set') then
    if v_band = 'both' or public.purchase_track_owns_band(v_email, v_other, o.id) then
      v_track := 'two_band_print'; v_steps := '{1,2,3}'; v_delivery := '{2,3}';
    else
      v_track := 'print_review'; v_steps := '{1}'; v_delivery := '{1}';
    end if;
  elsif v_key like 'bte\_%' then
    v_track := 'book_buyer'; v_steps := '{1,2,3}';
    if v_key like '%\_print' then v_delivery := '{3}'; end if;
    -- Buying the book ends the Chapter 1 track.
    update public.followup_email_queue
       set status = 'cancelled', error_message = 'bought Back to Eden', updated_at = now()
     where recipient_email = v_email and track = 'back_to_eden_ch1' and status = 'pending';
  elsif v_key = 'deep_dive_guide' then
    v_track := 'guide_buyer'; v_steps := '{1,2,3}';
    -- Buying the guide ends the quiz track.
    update public.nurture_email_queue
       set status = 'cancelled', error_message = left(coalesce(error_message, '') || ' [bought the Deep-Dive Guide]', 500), updated_at = now()
     where lower(recipient_email) = v_email and status = 'pending';
  else
    return 0;
  end if;

  -- Digital orders have no shipping name; fall back to the name typed at Stripe checkout.
  v_first := nullif(btrim(split_part(coalesce(nullif(btrim(o.shipping_name), ''),
                                             o.raw->'customer_details'->>'name', ''), ' ', 1)), '');
  if v_first is not null then v_first := upper(left(v_first, 1)) || substr(v_first, 2); end if;

  v_anchor := coalesce(o.delivered_at, o.shipped_at + interval '10 days');
  foreach s in array v_steps loop
    insert into public.followup_email_queue
      (recipient_email, first_name, track, sequence_position, order_id, scheduled_for, anchor)
    values (v_email, v_first, v_track, s, o.id,
            case
              when s = any (v_delivery) then
                case when v_anchor is null then null
                     else greatest(v_anchor + public.purchase_track_offset(v_track, s), now()) end
              else p_at + public.purchase_track_offset(v_track, s)
            end,
            case when s = any (v_delivery) then 'delivery' else 'order' end)
    on conflict (recipient_email, track, sequence_position) do nothing;
    if found then v_n := v_n + 1; end if;
  end loop;
  return v_n;
end;
$$;
