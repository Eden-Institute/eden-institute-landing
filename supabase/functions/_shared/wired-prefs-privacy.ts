// What wired-matches may STORE in wired_family_prefs (2026-12-11). The privacy page, section 10 (Camila's approved
// copy, 11/19), says the quiz keeps "your state only if you tick the ESA box". The results page still sends the
// state after the box is unticked, and the matches call may use it for that one request, but it is never kept:
// both the state column and the copy inside the filters JSON are null unless ESA-only is on.

export interface MatchFilters { withinBudget: boolean; christianOnly: boolean; esaOnly: boolean; state: string | null }

export function keptPrefs(filters: MatchFilters, state: string | null): { filters: MatchFilters; state: string | null } {
  const keep = filters.esaOnly && !!state ? state : null;
  return { filters: { ...filters, state: keep }, state: keep };
}
