// supabase/functions/_shared/wired-launch.ts
//
// ONE switch for everything that INVITES people to the Wired quiz (the curriculum finder page, the shortlist
// email and PDF). The quiz itself ships dark (WIRED_ENABLED secret, wired-gate.ts) and /wired is noindex, so
// until launch day no page, email or PDF may send a mom there: she would land on "This page isn't open yet".
// Launch day: set this to true (same PR as /wired going indexable), redeploy curriculum-shortlist + wired-pdf.
// ON since the Wired public launch, Wed 2027-01-20 (Camila's decision 2026-12-17 17:17 CT, NP's 1/13 page; merged
// only on her go typed in the Lane 2 chat, together with the WIRED_ENABLED secret).
export const WIRED_IS_PUBLIC = true;
