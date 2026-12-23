// Vercel Cron entry point for the list emails (Fridays and one-offs), every 15 minutes.
//
// 2026-12-23 (Lane 2): list emails go out through our own sender, list-send, instead of Resend
// Broadcasts. Each run starts any email whose time has come and sends it in batches of 100. With
// nothing due it is one database read. A repeat or overlapping run cannot send twice: a batch is
// claimed in Postgres and carries a Resend Idempotency-Key.
//
// Pattern mirrors api/cron/refresh-broadcasts.ts. Same env vars.

import { cronHandler } from '../_lib/cron-forward.js';

export default cronHandler({
  name: 'send-list-emails cron',
  efName: 'list-send',
  body: { mode: 'run_due' },
});

export const config = { runtime: 'edge' };
