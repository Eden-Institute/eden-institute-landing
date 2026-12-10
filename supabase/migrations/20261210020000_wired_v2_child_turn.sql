-- ============================================================================
-- Wired quiz v2 (2026-12-09), the child's turn (grades 3-5): Wired_Quiz_v2_Redesign.md "Build spec for Lane 2"
-- item 6. Stored as its own wired_sessions row, rater_role 'child_via_parent', bank_version 'g35-kid-v1', shown
-- beside mom's results and NEVER blended.
--
--   1. rater_role may be 'child_via_parent' (one per child per quiz year: the W1 unique index already keys on
--      rater_role).
--   2. The kid bank row (inactive: it is never "the" active g3_5 bank; it is loaded by version only).
--   3. wired_submit: the blend guard ignores the child's turn, so a mom / teen / observer submit after it is not
--      sent round the stale_blend loop. The body is the 20261119174139 function exactly (live md5 of prosrc checked
--      equal 2026-12-09: db2200d8451960191361df2c43df7dc1) with that ONE added line.
-- Idempotent.
-- ============================================================================

alter table public.wired_sessions drop constraint if exists wired_sessions_rater_role_check;
alter table public.wired_sessions add constraint wired_sessions_rater_role_check
  check (rater_role in ('mom', 'teen', 'observer', 'child_via_parent'));

insert into public.wired_question_banks (version, set_kind, bank, active, approved_at)
values ('g35-kid-v1', 'g3_5', $bank${"version":"g35-kid-v1","set_kind":"g3_5","kind":"kid_turn","approved_at":"2026-12-09","source":"Wired_Quiz_v2_Redesign.md (grades 3-5 statement bank, approved 12/9 6:55 PM CT)","prompt":"Would you rather...?","rounds":[{"id":"g35k-r1","options":[{"id":"g35k-r1a","domain":"storyteller","text":"hear one more chapter of a read-aloud"},{"id":"g35k-r1b","domain":"organizer","text":"solve a tricky riddle or puzzle"},{"id":"g35k-r1c","domain":"designer","text":"draw a map of a made-up land"}]},{"id":"g35k-r2","options":[{"id":"g35k-r2a","domain":"maker","text":"build a fort out of boxes and blankets"},{"id":"g35k-r2b","domain":"psalmist","text":"learn a new song by ear"},{"id":"g35k-r2c","domain":"connector","text":"plan a game for the whole family"}]},{"id":"g35k-r3","options":[{"id":"g35k-r3a","domain":"ponderer","text":"sit somewhere quiet and just think"},{"id":"g35k-r3b","domain":"cultivator","text":"look for bugs and birds in the yard"},{"id":"g35k-r3c","domain":"seeker","text":"ask a big question about God"}]},{"id":"g35k-r4","options":[{"id":"g35k-r4a","domain":"storyteller","text":"make up a story and tell it out loud"},{"id":"g35k-r4b","domain":"maker","text":"take apart an old gadget to see inside"},{"id":"g35k-r4c","domain":"ponderer","text":"work out a problem alone before asking anyone"}]},{"id":"g35k-r5","options":[{"id":"g35k-r5a","domain":"organizer","text":"sort a messy drawer into neat groups"},{"id":"g35k-r5b","domain":"psalmist","text":"drum a beat on the table"},{"id":"g35k-r5c","domain":"cultivator","text":"plant seeds and watch them grow"}]},{"id":"g35k-r6","options":[{"id":"g35k-r6a","domain":"designer","text":"rearrange a room so it looks just right"},{"id":"g35k-r6b","domain":"connector","text":"help a younger child who is stuck"},{"id":"g35k-r6c","domain":"seeker","text":"talk about whether a character did the right thing"}]},{"id":"g35k-r7","options":[{"id":"g35k-r7a","domain":"storyteller","text":"write a letter or a funny story"},{"id":"g35k-r7b","domain":"psalmist","text":"play or sing along with music"},{"id":"g35k-r7c","domain":"seeker","text":"wonder out loud why God made something the way He did"}]},{"id":"g35k-r8","options":[{"id":"g35k-r8a","domain":"organizer","text":"keep score and figure out who is winning"},{"id":"g35k-r8b","domain":"connector","text":"work on a project with a friend"},{"id":"g35k-r8c","domain":"ponderer","text":"spend an afternoon alone in a cozy spot"}]},{"id":"g35k-r9","options":[{"id":"g35k-r9a","domain":"designer","text":"design a Lego build with no instructions"},{"id":"g35k-r9b","domain":"maker","text":"help cook supper, measuring and stirring"},{"id":"g35k-r9c","domain":"cultivator","text":"take care of a pet or a farm animal"}]}]}$bank$::jsonb, false, '2026-12-09')
on conflict (version) do nothing;

create or replace function public.wired_submit(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_email     text := lower(btrim(coalesce(p->>'email', '')));
  v_year      integer := (p->>'quiz_year')::integer;
  v_family    uuid;
  v_child     uuid;
  v_session   uuid;
  v_nick      text;
  v_grade     integer;
  v_free_used integer;
  v_tomb      integer;
  v_free      boolean;
  v_new_child boolean := false;
  v_unlocked  text;
  v_pilot     boolean := coalesce((p->>'is_pilot_retake')::boolean, false);
  v_expected  uuid[];
  v_current   uuid[];
  v_weights   jsonb;
begin
  if v_email = '' or v_year is null then
    raise exception 'wired_submit: email and quiz_year are required' using errcode = '22023';
  end if;

  -- Family: one per email; then lock it so two submissions cannot both claim a free slot.
  insert into public.wired_families (email, first_name)
  values (v_email, nullif(btrim(coalesce(p->>'first_name', '')), ''))
  on conflict ((lower(email))) do update
    set first_name = coalesce(excluded.first_name, public.wired_families.first_name)
  returning id into v_family;
  perform 1 from public.wired_families where id = v_family for update;

  -- ── Mom's own (adult) set: no child; result goes to wired_family_results ──
  if p->'child' is null or jsonb_typeof(p->'child') = 'null' then
    begin
      insert into public.wired_sessions (family_id, child_id, rater_role, bank_version, quiz_year,
                                         raw_answers, scores, top3, renaissance, engine_version,
                                         attribution, started_at, completed_at)
      values (v_family, null, 'mom', p->>'bank_version', v_year,
              p->'raw_answers', p->'scores', array(select jsonb_array_elements_text(coalesce(p->'top3', '[]'::jsonb))),
              (p->>'renaissance')::boolean, p->>'engine_version',
              p->'attribution', nullif(p->>'started_at', '')::timestamptz, now())
      returning id into v_session;
    exception when unique_violation then
      return jsonb_build_object('status', 'already_completed', 'family_id', v_family);
    end;
    insert into public.wired_family_results (family_id, quiz_year, adult_scores, teaching_style, session_id, computed_at)
    values (v_family, v_year, p->'scores', p->'teaching_style', v_session, now())
    on conflict (family_id, quiz_year) do update
      set adult_scores = excluded.adult_scores, teaching_style = excluded.teaching_style,
          session_id = excluded.session_id, computed_at = now();
    return jsonb_build_object('status', 'ok', 'family_id', v_family, 'session_id', v_session);
  end if;

  -- ── Child quiz ──
  v_nick  := btrim(coalesce(p->'child'->>'nickname', ''));
  v_grade := (p->'child'->>'grade')::integer;

  if nullif(p->>'child_id', '') is not null then
    select id into v_child from public.wired_children
     where id = (p->>'child_id')::uuid and family_id = v_family and removed_at is null;
    if v_child is null then
      return jsonb_build_object('status', 'unknown_child', 'family_id', v_family);
    end if;
  else
    select id into v_child from public.wired_children
     where family_id = v_family and removed_at is null and lower(nickname) = lower(v_nick)
     order by created_at limit 1;
  end if;

  if v_child is null then
    select count(*) into v_free_used from public.wired_children where family_id = v_family and free_slot;
    select coalesce(max(free_slots_used), 0) into v_tomb from public.wired_tombstones where email_hash = p->>'email_hash';
    v_free := (v_free_used + v_tomb) < 2;
    insert into public.wired_children (family_id, nickname, grade, free_slot, unlocked_via, unlocked_at)
    values (v_family, v_nick, v_grade, v_free, case when v_free then 'free' end, case when v_free then now() end)
    returning id into v_child;
    v_new_child := true;
  else
    update public.wired_children set grade = v_grade where id = v_child and grade is distinct from v_grade;
  end if;

  -- Blend guard: the caller's blend must cover exactly the raters on record now.
  v_expected := coalesce(array(select (jsonb_array_elements_text(coalesce(p->'results'->'expected_session_ids', '[]'::jsonb)))::uuid order by 1), '{}');
  v_current  := coalesce(array(select id from public.wired_sessions
                                where child_id = v_child and quiz_year = v_year
                                  and completed_at is not null and not is_pilot_retake
                                  and rater_role <> 'child_via_parent'
                                order by id), '{}');
  if not v_pilot and v_current is distinct from v_expected then
    return jsonb_build_object('status', 'stale_blend', 'family_id', v_family, 'child_id', v_child, 'current', to_jsonb(v_current));
  end if;

  begin
    insert into public.wired_sessions (family_id, child_id, rater_role, observer_id, bank_version, quiz_year,
                                       grade_at_quiz, is_pilot_retake, raw_answers, scores, top3, renaissance,
                                       engine_version, family_answers, attribution, started_at, completed_at)
    values (v_family, v_child, coalesce(p->>'rater_role', 'mom'), nullif(p->>'observer_id', '')::uuid,
            p->>'bank_version', v_year, v_grade, v_pilot,
            p->'raw_answers', p->'scores', array(select jsonb_array_elements_text(coalesce(p->'top3', '[]'::jsonb))),
            (p->>'renaissance')::boolean, p->>'engine_version', p->'family_answers', p->'attribution',
            nullif(p->>'started_at', '')::timestamptz, now())
    returning id into v_session;
  exception when unique_violation then
    return jsonb_build_object('status', 'already_completed', 'family_id', v_family, 'child_id', v_child);
  end;

  -- Results: the blended profile including this rater (a pilot retake is kept for the
  -- reliability study only and never moves the results).
  if not v_pilot then
    v_weights := coalesce(p->'results'->'weights', '{}'::jsonb);
    if v_weights ? 'new' then
      v_weights := (v_weights - 'new') || jsonb_build_object(v_session::text, v_weights->'new');
    end if;
    insert into public.wired_results (child_id, quiz_year, blended_scores, top3, renaissance, weights,
                                      session_ids, matches_snapshot, engine_version, computed_at)
    values (v_child, v_year, p->'results'->'blended_scores',
            array(select jsonb_array_elements_text(coalesce(p->'results'->'top3', '[]'::jsonb))),
            coalesce((p->'results'->>'renaissance')::boolean, false), v_weights,
            v_expected || v_session, p->'results'->'matches_snapshot', p->'results'->>'engine_version', now())
    on conflict (child_id, quiz_year) do update
      set blended_scores = excluded.blended_scores, top3 = excluded.top3, renaissance = excluded.renaissance,
          weights = excluded.weights, session_ids = excluded.session_ids,
          matches_snapshot = excluded.matches_snapshot, engine_version = excluded.engine_version, computed_at = now();
  end if;

  select unlocked_via into v_unlocked from public.wired_children where id = v_child;
  return jsonb_build_object('status', 'ok', 'family_id', v_family, 'child_id', v_child, 'session_id', v_session,
                            'unlocked', v_unlocked is not null, 'new_child', v_new_child);
end;
$$;

revoke execute on function public.wired_submit(jsonb) from public, anon, authenticated;
grant execute on function public.wired_submit(jsonb) to service_role;
