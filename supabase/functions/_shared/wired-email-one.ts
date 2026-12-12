// supabase/functions/_shared/wired-email-one.ts
//
// Fearfully & Wonderfully Wired, W8a: learner email 1 ("Results + the free PDF", `em-1`), word for
// word from Camila's approved copy (answer 32, via WIRED_PDF_COPY.emails). It is on the `learner`
// list (own unsubscribe, {{UNSUB_URL}} filled by applyUnsub) and exempt from the one-a-day guard
// (answer 5: results she asked for). The button carries her private results link (?t=token; the
// results page moves it to her device and strips it from the address bar, answer 12).
// Since W9 (2026-11-20) the footer carries the approved "Delete my quiz data" link (/wired/delete) next to
// Unsubscribe. Before W9 it had nowhere to go, so
// the footer keeps the order sentence + Unsubscribe + the business name and address.

import { WIRED_PDF_COPY as COPY, type CopyItem } from "./wired-pdf-content.ts";
import { BRAND, emailShell } from "./nurture-email-templates.ts";
import { type EmailTag, tagEmailHtml, tagEmailText } from "./email-utm.ts";
import { fillNickname, PILOT_NEXT_STEP, pilotPageUrl } from "./wired-pilot-next-step.ts";

const KEY = "Results + the free PDF (`em-1`)";
const SITE = "https://edeninstitute.health";
const ADDRESS = "Rooted in Faith Ventures LLC &middot; 303 Holly Cir, Unit 3262, Clarksville, TN 37043";
const INK = BRAND.footerOnForest;
const UTM: EmailTag = { medium: "nurture", campaign: "learner_quiz", content: "email_1" };
const UTM_QUERY = "utm_source=email&utm_medium=nurture&utm_campaign=learner_quiz&utm_content=email_1";

/** "is a Maker" / "is an Organizer": the shared headline template always says "a". Only the template's own
 *  "is a [Wiring]...right now." ending is touched, never the nickname. */
const article = (s: string) => s.replace(/ is a (?=[AEIOU][A-Za-z-]*(?: blend)?, right now\.$)/, " is an ");

/** The first sentence of the approved Renaissance line (results page copy, 11/19). */
function renaissanceLine(nickname: string): string {
  const block = COPY.results["Renaissance profile (only when the top 5 are within 10 points)"];
  if (!block?.length) throw new Error("wired email 1: the approved Renaissance line is missing");
  const s = block[0].s;
  return fillNickname(s.slice(0, s.indexOf(". ") + 1), nickname);
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const fill = (s: string, v: Record<string, string>) => s.replace(/\[([^\]]+)\]/g, (m, k) => (k in v ? v[k] : m));

function items(): CopyItem[] {
  const b = COPY.emails[KEY];
  if (!b) throw new Error(`wired email 1 copy missing: ${KEY}`);
  return b;
}
const field = (it: CopyItem[], prefix: string) => {
  const f = it.find((i) => i.s.startsWith(prefix));
  if (!f) throw new Error(`wired email 1: '${prefix}' missing`);
  return f.s.slice(prefix.length).trim();
};

export interface EmailOne { subject: string; preview: string; html: string; text: string; buttonUrl: string }

/**
 * `top3` = the child's top 3 wiring NAMES in order. Leaves {{UNSUB_URL}} for applyUnsub.
 * `pilotNextStep` (2026-11-30, approved 18:48 CT): the TESTER version for a selected tester whose next step is
 * Survey 1: under the results button the approved line + a plain "Answer Survey 1" link to her tester page, and
 * the approved pilot footer sentence. Everything else is unchanged; paying families never get it.
 * `headline` (Camila 2026-12-12, review page card 1 A): the same approved v2 headline the results page and the
 * PDF carry ("Lily is a Maker, right now."), on its own bold line under the greeting. `renaissance` (card 2): that
 * child gets the first sentence of the approved Renaissance line instead. Neither = the email as it was.
 */
export function buildEmailOne(o: { firstName: string | null; nickname: string; top3: string[]; resultsToken: string; pilotNextStep?: boolean; headline?: string | null; renaissance?: boolean }): EmailOne {
  const it = items();
  const v: Record<string, string> = { Nickname: o.nickname, "first name": o.firstName ?? "", A: o.top3[0] ?? "", B: o.top3[1] ?? "", C: o.top3[2] ?? "" };
  const subject = fill(field(it, "Subject:"), v);
  const preview = fill(field(it, "Preview:"), v);
  const [btnLabel, btnTarget] = field(it, "Button:").split(" -> ");
  const utm = btnTarget.slice(btnTarget.indexOf("?") + 1);
  const buttonUrl = `${SITE}/wired/results?t=${encodeURIComponent(o.resultsToken)}&${utm}`;

  const start = it.findIndex((i) => i.s.startsWith("Hi "));
  const end = it.findIndex((i) => i.s === "Camila");
  const body = it.slice(start + 1, end).map((i) => i.s);
  // No first name: the approved observer invite's plain "Hi," (never invent a greeting).
  const greeting = o.firstName ? fill(it[start].s, v) : "Hi,";
  const paidFooter = field(it, "Footer:").split(" Unsubscribe from these emails")[0].trim();
  const footerLine = o.pilotNextStep ? PILOT_NEXT_STEP.footerSentence : paidFooter;
  // tagEmailUrl leaves ?t= links alone, so this one carries its UTM by hand, like the results button.
  const surveyUrl = o.pilotNextStep ? `${pilotPageUrl(o.resultsToken)}&${UTM_QUERY}` : null;
  const headline = o.renaissance ? renaissanceLine(o.nickname) : o.headline ? article(o.headline) : null;
  const surveyLine = fillNickname(PILOT_NEXT_STEP.emailLine, o.nickname);

  const p = (s: string) => `<p style="margin:0 0 16px 0;font-family:Georgia,serif;font-size:16px;line-height:1.6;color:${BRAND.text};">${esc(s)}</p>`;
  const button = `<p style="margin:8px 0 24px 0;text-align:center;"><a href="${esc(buttonUrl)}" style="display:inline-block;background:#2C3E2D;color:#FFFFFF;font-family:Georgia,serif;font-size:15px;font-weight:bold;text-decoration:none;padding:12px 26px;border-radius:4px;">${esc(fill(btnLabel, v))}</a></p>`;
  const surveyBlock = surveyUrl
    ? `<p style="margin:0 0 16px 0;font-family:Georgia,serif;font-size:16px;line-height:1.6;color:${BRAND.text};">${esc(surveyLine)}<br><a href="${esc(surveyUrl)}" style="color:#2C3E2D;text-decoration:underline;">${esc(PILOT_NEXT_STEP.button)}</a></p>`
    : "";
  const html = emailShell(
    `<span style="display:none;max-height:0;overflow:hidden;">${esc(preview)}</span>` +
      p(greeting) +
      (headline ? `<p style="margin:0 0 16px 0;font-family:Georgia,serif;font-size:18px;line-height:1.5;font-weight:bold;color:#2C3E2D;">${esc(headline)}</p>` : "") +
      body.map((s) => (s === "[button]" ? button + surveyBlock : p(fill(s, v)))).join("") +
      `<p style="margin:24px 0 0 0;font-family:Georgia,serif;font-size:16px;font-weight:bold;">Camila</p>` +
      `<p style="margin:4px 0 0 0;font-family:Georgia,serif;font-size:14px;">The Eden Institute</p>`,
    `<tr><td style="font-family:Georgia,serif;font-size:12px;color:${INK};text-align:center;">${esc(footerLine)}</td></tr>
<tr><td style="font-family:Georgia,serif;font-size:12px;color:${INK};text-align:center;padding-top:6px;">${ADDRESS}</td></tr>
<tr><td style="text-align:center;padding-top:8px;"><a href="{{UNSUB_URL}}" style="font-family:Georgia,serif;font-size:12px;color:${INK};text-decoration:underline;">Unsubscribe from these emails</a> &middot; <a href="https://edeninstitute.health/wired/delete" style="font-family:Georgia,serif;font-size:12px;color:${INK};text-decoration:underline;">Delete my quiz data</a></td></tr>`,
    { shopCard: false },
  );
  const text = [
    greeting,
    ...(headline ? [headline] : []),
    ...body.flatMap((s) => (s === "[button]"
      ? [`${fill(btnLabel, v)}: ${buttonUrl}`, ...(surveyUrl ? [`${surveyLine}
${PILOT_NEXT_STEP.button}: ${surveyUrl}`] : [])]
      : [fill(s, v)])),
    "Camila", "The Eden Institute", "",
    footerLine, ADDRESS.replace("&middot;", "·"), "Unsubscribe from these emails: {{UNSUB_URL}}", "Delete my quiz data: https://edeninstitute.health/wired/delete",
  ].join("\n\n");
  return { subject, preview, html: tagEmailHtml(html, UTM), text: tagEmailText(text, UTM), buttonUrl };
}
