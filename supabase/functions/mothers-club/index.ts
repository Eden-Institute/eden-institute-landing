// mothers-club: the free 9-week Starter sign-up for Megan Myrick's Mothers Club (/mothers-club, 2026-12-22).
//
// GET  -> { open }: is there a gift left?
// POST { first_name, email, band, attribution?, website? } -> { ok: true } | { full: true } | an error to show her.
// A new claim and a repeat one get the SAME answer, so the page never says who already has a Starter.
// The claim itself is one database call (mothers_club_claim: cap, one per family, list sign-up). The gift then goes
// out through the usual Starter rail: nudged here, and the 10-minute drain is the backstop.
// Public (verify_jwt = false): honeypot field, rate limits per IP and per email.

import { handle } from "../_shared/mothers-club.ts";

Deno.serve(handle);
