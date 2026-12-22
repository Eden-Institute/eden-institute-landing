// While the quiz is dark, /wired sends a visitor to the tester sign-up page, keeping the query string: WiredPilot stores
// utm_source / utm_medium / utm_campaign / utm_content as the application's attribution (book QR scans included).
// Only the query string travels, never the hash (a tester's private pass arrives there). replace(), so Back does not
// bounce her here again. Ends by itself at launch: WIRED_ENABLED=true means /wired is never dark.
export const pilotUrl = (search: string): string => `/wired/pilot${search}`;

export function goToPilot(): void {
  window.location.replace(pilotUrl(window.location.search));
}
