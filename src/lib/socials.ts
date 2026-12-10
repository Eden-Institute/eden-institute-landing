// Social profiles. Every one of these was opened in a browser on 2026-07-26 and
// confirmed to resolve — none are inferred from a handle.
//
// The 2026-07-26 rebrand renamed all three to Eden's Table. Instagram and Facebook
// changed USERNAME as well as display name, and neither platform redirects an old
// username: both old URLs now 404. If these ever change again, grep the whole repo,
// including supabase/functions/_shared/, because the email templates carry their own
// copies and a stale one ships a dead link to the whole list. index.html carries a
// static copy in its Organization JSON-LD sameAs.
//
// Pinterest is the account with the verified domain and the ad account
// (id 1122311307048395117). Note the username is TheEdenInstituteBoards, NOT
// "theedeninstitute" — that is a separate, near-empty duplicate account with no
// domain claim. Do not "correct" this URL to the shorter-looking one.
export const SOCIALS = [
  { label: "Instagram", href: "https://www.instagram.com/edenstablehomeschoolcurriculum/" },
  { label: "Facebook", href: "https://www.facebook.com/EdensTableHomeschoolCurriculum" },
  { label: "Pinterest", href: "https://www.pinterest.com/TheEdenInstituteBoards/" },
  // YouTube added 2026-12-10 (Camila, Lane 2: "add the youtube to all the things"): the two-show channel "The Crunchy
  // Table with Camila Johnson" (was "Garden & Table" until 12/10), handle @TheCrunchyTable (renamed 12/9, Lane 6). Opened in a browser 2026-12-10; its
  // canonical is youtube.com/channel/UCIC0-nzr3S5Wg_SIrf_fJKw. The old @TalesandTableTalk handle is released ~12/23.
  { label: "YouTube", href: "https://www.youtube.com/@TheCrunchyTable" },
  // Substack ("Letters from Eden's Table") removed 2026-12-08: Camila stopped it on
  // 2026-11-30 and chose to take every link to it off the site (her tap, Lane 2).
] as const;
