-- Wired pilot: the automatic "step is open" emails (Wired_Quiz_Pilot_Pieces.md section 11, approved by Camila
-- 2026-12-02 20:58 CT). Two new wired_email_queue kinds, queued by wired-pdf (planPilotStepEmails) and sent by
-- the wired email drain (sendPilotStep):
--   pilot_survey3_open  once per family  ("Survey 3 is open")
--   pilot_retake_open   once per child   ("Time for [Nickname]'s 30-day retake")
-- The unique indexes make "once" hold even if two runs plan at the same moment.

alter table public.wired_email_queue drop constraint wired_email_queue_kind_check;
alter table public.wired_email_queue add constraint wired_email_queue_kind_check
  check (kind = any (array['drip', 'july', 'observer_invite', 'observer_reminder', 'teen_ready', 'pdf_update',
                           'pilot_survey3_open', 'pilot_retake_open']));

create unique index if not exists wired_email_queue_pilot_survey3_once
  on public.wired_email_queue (family_id) where kind = 'pilot_survey3_open';
create unique index if not exists wired_email_queue_pilot_retake_once
  on public.wired_email_queue (family_id, child_id) where kind = 'pilot_retake_open';
