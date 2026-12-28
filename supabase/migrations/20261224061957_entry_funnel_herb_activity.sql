-- 2026-12-23 (Lane 2, Camila's growth plan for Biblically Rooted Nature Study, step 2; her taps "Start tonight" and
-- "Herb activity only"): the weekly herb activity email is its own list, so it gets its own entry_funnel value.
-- Nothing reads 'edens_table' or 'quiz_funnel' for these rows, so a sign-up here never joins the Friday list
-- (public.broadcast_audience) or any other sequence.
--
-- Alone in this file on purpose: a new enum value cannot be used in the transaction that adds it. Apply this BEFORE
-- any code that writes the value.
ALTER TYPE public.entry_funnel ADD VALUE IF NOT EXISTS 'herb_activity';
