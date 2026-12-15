-- ============================================================================
-- email_events: remove the private part of every clicked link ALREADY stored (ticket "Wired results link hole",
-- 2026-12-15). DRAFT: NOT APPLIED. Apply only after Camila / the lane says go.
--
-- Why: resend-webhook stored every clicked link in full, in clicked_url AND in the raw payload (raw.data.click.link).
-- A family's private Wired results link (/wired/results?t=<signed token>) opens her children's results for a year, so
-- it must not sit in a table. From the redeploy of resend-webhook on (_shared/email-link-redact.ts) new rows are stored
-- redacted; this file cleans the rows from before.
--
-- What it does: on OUR links only (host edeninstitute.health or a subdomain, or this project's own Supabase host,
-- whose functions carry the unsubscribe and download tokens), the VALUE of each private link parameter (t, c, r, k,
-- token, code, sig, pilot, access, after ? & or #) becomes "redacted". The page, the UTM tags and every other parameter
-- stay, so the dashboard's per-email / per-link counts still add up. Anybody else's link is untouched (YouTube's &t=
-- is a start time). The two patterns are the same as _shared/email-link-redact.ts (OWN_LINK_HOST, PRIVATE_LINK_PARAM);
-- email-link-redact.test.ts checks they stay in step.
--
-- Live data, read-only, 2026-12-15 (round 2 patterns): 176 rows of 19,100 change (the same 176 in clicked_url and in
-- raw.data.click.link): 55 on edeninstitute.health (9 of them /wired/results?t= links) and 121 on the project's
-- Supabase host. 65 third-party links with a same-named parameter are left alone. 0 rows carry access= today. After
-- redaction no two rows collide on the dedupe index email_events_dedupe_idx (checked: 0 colliding groups).
--
-- NOT covered (reported, not changed here): opened / delivered events keep the email's List-Unsubscribe header links
-- (unsubscribe?token=...) inside raw.data.headers; ~18.5k rows.
--
-- Idempotent: a redacted value is "redacted" again, and the WHERE clauses then match nothing. Order vs. deploy: either;
-- run it AFTER resend-webhook is redeployed so no unredacted row lands in between.
-- No new table, view or function: no grants needed.
-- ============================================================================

update public.email_events
   set clicked_url = regexp_replace(clicked_url, '([?&#](?:t|c|r|k|token|code|sig|pilot|access)=)[^&#]*', '\1redacted', 'g')
 where clicked_url ~* '^https?://([a-z0-9-]+\.)*(edeninstitute\.health|noeqztssupewjidpvhar\.supabase\.co)([:/?#]|$)'
   and clicked_url is distinct from regexp_replace(clicked_url, '([?&#](?:t|c|r|k|token|code|sig|pilot|access)=)[^&#]*', '\1redacted', 'g');

update public.email_events
   set raw = jsonb_set(raw, '{data,click,link}',
                       to_jsonb(regexp_replace(raw->'data'->'click'->>'link', '([?&#](?:t|c|r|k|token|code|sig|pilot|access)=)[^&#]*', '\1redacted', 'g')))
 where jsonb_typeof(raw->'data'->'click'->'link') = 'string'
   and (raw->'data'->'click'->>'link') ~* '^https?://([a-z0-9-]+\.)*(edeninstitute\.health|noeqztssupewjidpvhar\.supabase\.co)([:/?#]|$)'
   and (raw->'data'->'click'->>'link') is distinct from
       regexp_replace(raw->'data'->'click'->>'link', '([?&#](?:t|c|r|k|token|code|sig|pilot|access)=)[^&#]*', '\1redacted', 'g');
