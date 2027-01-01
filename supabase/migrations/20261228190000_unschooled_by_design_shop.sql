-- Unschooled by Design, Camila's second book: the rows and checks its checkout needs.
-- Prices are hers (2026-12-21): paperback $24.99, PDF $14.99, on sale 2027-01-20 on her go.
--
-- NOTHING GOES ON SALE HERE. The paperback row is INACTIVE, its print files are not set, and create-checkout also needs the UBD_SHOP_LIVE secret. Any one of those
-- refuses the sale. No Back to Eden, Sprouts or Seedlings row is touched.
--
--   1. lulu_printables: band 'ubd', book 'pb'. A band of its own: checkout checks every book of a
--      band, so a file-less row under 'bte' would stop Back to Eden print sales. The package id is
--      the Back to Eden paperback's (same specs); Lulu's validation has to confirm it.
--   2. products: the paperback. Shipping $8 for one copy (Camila 2026-12-28); each extra $1.25 is in
--      print-pricing.ts. stripe_retail_price_id stays NULL, like Back to Eden: checkout finds the
--      price by lookup key, and a price id would list the book in the /books storefront view.
--   3. book_downloads: the PDF's sku.
--   4. broadcast_audience: a buyer of this book is not a curriculum buyer, the same as the Back to
--      Eden paperback and PDF. Patched in place from the LIVE definition, so a newer version of the
--      function is never rolled back; stops the whole migration if the line is not there once.

begin;

alter table public.lulu_printables drop constraint if exists lulu_printables_band_check;
alter table public.lulu_printables add constraint lulu_printables_band_check
  check (band in ('sprouts', 'seedlings', 'bte', 'ubd'));

insert into public.lulu_printables (band, book_key, title, pod_package_id, page_count)
values ('ubd', 'pb', 'Unschooled by Design: How to Build an Education Around the Child God Gave You',
        '0600X0900.BW.STD.PB.060UW444.MXX', 274)
on conflict (band, book_key) do nothing;

insert into public.products
  (sku, name, product_type, retail_price_cents, founding_price_cents, founding_qty_limit,
   is_preorder, active, fulfillment, shipping_tier_cents, stripe_retail_price_id, stripe_lookup_key)
values
  ('ubd_paperback_print', 'Unschooled by Design, Paperback', 'book', 2499, 2499, null,
   false, false, 'lulu', 800, null, 'ubd_paperback_print')
on conflict (sku) do nothing;

alter table public.book_downloads drop constraint if exists book_downloads_sku_check;
alter table public.book_downloads add constraint book_downloads_sku_check
  check (sku in ('bte_paperback_digital', 'bte_study_journal_digital', 'bte_study_guide_digital', 'ubd_paperback_digital'));

do $patch$
declare
  v_old constant text := $q$'bte_paperback_digital', 'bte_paperback_print')$q$;
  v_new constant text := $q$'bte_paperback_digital', 'bte_paperback_print', 'ubd_paperback_digital', 'ubd_paperback_print')$q$;
  v_def text := pg_get_functiondef('public.broadcast_audience(text, timestamptz)'::regprocedure);
begin
  if position('ubd_paperback_print' in v_def) > 0 then return; end if;
  if (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 1 then
    raise exception 'broadcast_audience changed: the book buyers line was not found exactly once';
  end if;
  execute replace(v_def, v_old, v_new);
end
$patch$;

commit;
