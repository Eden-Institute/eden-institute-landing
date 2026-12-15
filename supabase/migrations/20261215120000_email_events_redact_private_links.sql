-- ============================================================================
-- email_events: remove the private part of every clicked link ALREADY stored (ticket "Wired results link hole",
-- 2026-12-15). DRAFT: NOT APPLIED. Apply only after Camila / the lane says go.
--
-- Why: resend-webhook stored every clicked link in full, in clicked_url AND in the raw payload (raw.data.click.link).
-- A family's private Wired results link (/wired/results?t=<signed token>) opens her children's results for a year, so
-- it must not sit in a table. From the redeploy of resend-webhook on (_shared/email-link-redact.ts) new rows are stored
-- redacted; this file cleans the rows from before.
--
-- What it does: the VALUE of each private link parameter (t, c, r, k, token, code, sig, pilot, after ? & or #) becomes
-- "redacted". The page, the UTM tags and every other parameter stay, so the dashboard's per-email / per-link counts
-- still add up. The pattern is the same one as _shared/email-link-redact.ts (PRIVATE_LINK_PARAM); keep them in step.
--
-- Live data, read-only, 2026-12-15: 241 rows of 19,092 carry such a parameter (the same 241 in clicked_url and in
-- raw.data.click.link), 9 of them a /wired/results?t= link. After redaction no two rows collide on the dedupe index
-- email_events_dedupe_idx (checked: 0 colliding groups).
--
-- NOT covered (reported, not changed here): opened / delivered events keep the email's List-Unsubscribe header links
-- (unsubscribe?token=...) inside raw.data.headers; ~18.5k rows.
--
-- Idempotent: a redacted value is "redacted" again, and the WHERE clauses then match nothing. Order vs. deploy: either;
-- run it AFTER resend-webhook is redeployed so no unredacted row lands in between.
-- No new table, view or function: no grants needed.
-- ============================================================================

update public.email_events
   set clicked_url = regexp_replace(clicked_url, '([?&#](?:t|c|r|k|token|code|sig|pilot)=)[^&#]*', '\1redacted', 'g')
 where clicked_url is not null
   and clicked_url is distinct from regexp_replace(clicked_url, '([?&#](?:t|c|r|k|token|code|sig|pilot)=)[^&#]*', '\1redacted', 'g');

update public.email_events
   set raw = jsonb_set(raw, '{data,click,link}',
                       to_jsonb(regexp_replace(raw->'data'->'click'->>'link', '([?&#](?:t|c|r|k|token|code|sig|pilot)=)[^&#]*', '\1redacted', 'g')))
 where jsonb_typeof(raw->'data'->'click'->'link') = 'string'
   and (raw->'data'->'click'->>'link') is distinct from
       regexp_replace(raw->'data'->'click'->>'link', '([?&#](?:t|c|r|k|token|code|sig|pilot)=)[^&#]*', '\1redacted', 'g');
