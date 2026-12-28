// The Unschooled by Design shop migration, in an in-memory Postgres (PGlite) on top of the tables as the real
// Back to Eden migration leaves them. broadcast_audience is a stand-in holding the live line the patch looks for.
import { assert, assertEquals, assertRejects } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { PGlite } from 'npm:@electric-sql/pglite@0.3.14';

const BTE = new URL('../migrations/20260925200000_back_to_eden_book_shop.sql', import.meta.url);
const UBD = new URL('../migrations/20261228190000_unschooled_by_design_shop.sql', import.meta.url);

const audience = (line: string) => `
  create or replace function broadcast_audience(p_audience text, p_as_of timestamptz default now())
  returns table(email text) language sql stable security definer as $function$
    select o.customer_email from public.orders o where coalesce(o.lookup_key, '') not in (${line})
  $function$;
  revoke all on function broadcast_audience(text, timestamptz) from public;`;
const LIVE_LINE = "'deep_dive_guide', 'bte_paperback_digital', 'bte_paperback_print'";

async function fresh(line = LIVE_LINE) {
  const pg = new PGlite();
  await pg.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema storage;
    create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    create table orders (id uuid primary key default gen_random_uuid(), customer_email text, lookup_key text);
    create table products (sku text primary key, name text, product_type text, retail_price_cents int, founding_price_cents int,
      founding_qty_limit int, is_preorder boolean, active boolean, fulfillment text, shipping_tier_cents int,
      stripe_retail_price_id text, updated_at timestamptz);
    create table lulu_printables (band text, book_key text, title text, pod_package_id text, page_count int, interior_url text,
      cover_url text, printable_id text, updated_at timestamptz, primary key (band, book_key));
  `);
  await pg.exec(await Deno.readTextFile(BTE));
  await pg.exec(audience(line));
  return pg;
}
const t = (name: string, fn: () => Promise<void>) => Deno.test({ name, fn, sanitizeOps: false, sanitizeResources: false });

t('adds the book switched off, with $8 shipping and no files, and leaves Back to Eden as it was', async () => {
  const pg = await fresh();
  const bte = () => pg.query("select * from products where sku like 'bte%' order by sku").then((r) => r.rows);
  const before = await bte();
  await pg.exec(await Deno.readTextFile(UBD));
  assertEquals(await bte(), before);
  const p = (await pg.query("select * from products where sku = 'ubd_paperback_print'")).rows[0] as Record<string, unknown>;
  assertEquals([p.active, p.shipping_tier_cents, p.retail_price_cents, p.is_preorder, p.stripe_retail_price_id, p.stripe_lookup_key], [false, 800, 2499, false, null, 'ubd_paperback_print']);
  const l = (await pg.query("select * from lulu_printables where band = 'ubd'")).rows as Record<string, unknown>[];
  assertEquals(l.map((r) => [r.book_key, r.page_count, r.interior_url, r.cover_url]), [['pb', 274, null, null]]);
});

t('a second run changes nothing, so it cannot switch a live book off again', async () => {
  const pg = await fresh();
  const sql = await Deno.readTextFile(UBD);
  await pg.exec(sql);
  await pg.exec("update products set active = true, shipping_tier_cents = 1 where sku = 'ubd_paperback_print'; update lulu_printables set interior_url = 'x' where band = 'ubd'");
  await pg.exec(sql);
  assertEquals((await pg.query("select active, shipping_tier_cents from products where sku = 'ubd_paperback_print'")).rows, [{ active: true, shipping_tier_cents: 1 }]);
  assertEquals((await pg.query("select interior_url from lulu_printables where band = 'ubd'")).rows, [{ interior_url: 'x' }]);
});

t('the PDF can be delivered, and an unknown sku still cannot', async () => {
  const pg = await fresh();
  await pg.exec(await Deno.readTextFile(UBD));
  await pg.exec("insert into book_downloads (stripe_checkout_session_id, sku, download_token) values ('s1', 'ubd_paperback_digital', 'a'), ('s2', 'bte_study_guide_digital', 'b')");
  await assertRejects(() => pg.exec("insert into book_downloads (stripe_checkout_session_id, sku, download_token) values ('s3', 'nope', 'c')"));
});

t('a book buyer is not counted as a curriculum buyer, and the function keeps its rights', async () => {
  const pg = await fresh();
  const acl = async () => (await pg.query("select proacl::text a, prosecdef d from pg_proc where proname = 'broadcast_audience'")).rows;
  const before = await acl();
  await pg.exec(await Deno.readTextFile(UBD));
  await pg.exec("insert into orders (customer_email, lookup_key) values ('a', 'ubd_paperback_print'), ('b', 'ubd_paperback_digital'), ('c', 'bte_paperback_print'), ('d', 'sprouts_print_set')");
  assertEquals((await pg.query("select email from broadcast_audience('weekly')")).rows, [{ email: 'd' }]);
  assertEquals(await acl(), before);
});

t('stops, changing nothing, if the live audience function no longer has the line', async () => {
  const pg = await fresh("'deep_dive_guide'");
  const sql = await Deno.readTextFile(UBD);
  const err = await assertRejects(() => pg.exec(sql));
  assert(String(err).includes('broadcast_audience changed'));
  await pg.exec('rollback');
  assertEquals((await pg.query("select sku from products where sku like 'ubd%'")).rows, []);
});
