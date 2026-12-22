-- ============================================================================
-- Wired quiz v2: the "Would [Nickname] rather" screens read as a question.
-- "Would {name} rather..." becomes "Would {name} rather...?" in the four child banks (k2, g35, g68, g912).
-- Prompt text only: no option, id, domain, score or active flag changes, and stored sessions are untouched.
-- Idempotent (matches the old wording only). Undo = the same update with the two wordings swapped.
-- ============================================================================
update public.wired_question_banks
   set bank = jsonb_set(bank, '{tiebreak,prompt}', to_jsonb('Would {name} rather...?'::text), false)
 where version in ('k2-v2', 'g35-v2', 'g68-v2', 'g912-v2')
   and bank->'tiebreak'->>'prompt' = 'Would {name} rather...';
