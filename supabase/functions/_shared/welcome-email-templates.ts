// At-signup welcome emails sent by resend-waitlist: the Sprouts and Seedlings free
// week (edens_table funnel), the Eden's Table fallback welcome, and the
// Cultivators / Practitioners band waitlist welcome.
//
// Moved out of resend-waitlist/index.ts on 2026-09-15 (founder decision: "Match, test
// copies first") so they wear the same chrome as the day-7 Starter offer and the quiz
// emails: the shared emailShell, palette and paragraph, heading, button and divider
// helpers from nurture-email-templates.ts. Only the look changed. Every sentence,
// link, subject and footer line is the one these emails already carried, which is why
// they pass their own footer rows to emailShell instead of taking emailWrapper's
// standard footer (that one has different provenance wording and social links).
// welcome-email-templates.test.ts pins the wording. Voice rule: no em dashes.
// 2026-09-24, both elementary bands on sale: the homeschool welcome was rewritten
// (see buildHomeschoolEmail), each free-week email gained one start-rule line
// pointing to the other band, and the retired card-deck sentence came out.

import { BRAND, brandButton, emailShell, goldDivider, heading, p } from './nurture-email-templates.ts';
import { HERB_GROUP_URL, HERB_OPEN_BUTTON, HERB_WELCOME, type HerbWeek, herbPageUrl, herbSubject } from './herb-activity.ts';

const POSTAL_ROW = `<tr><td style="font-family:Georgia,serif;font-size:11px;color:${BRAND.footerOnForest};text-align:center;padding-top:6px;">Rooted in Faith Ventures LLC &middot; 303 Holly Cir, Unit 3262, Clarksville, TN 37043</td></tr>`;
const UNSUB_ROW = `<tr><td style="text-align:center;padding-top:8px;"><a href="{{UNSUB_URL}}" style="font-family:Georgia,serif;font-size:11px;color:${BRAND.footerOnForest};text-decoration:underline;">Unsubscribe</a></td></tr>`;

function footerRows(provenance: string, brandLine: string | null): string {
  const brand = brandLine
    ? `<tr><td style="font-family:Georgia,serif;font-size:14px;font-weight:bold;color:#FFFFFF;text-align:center;">${brandLine}</td></tr>\n`
    : '';
  const provenancePad = brandLine ? 16 : 0;
  return `${brand}<tr><td style="font-family:Georgia,serif;font-size:11px;color:${BRAND.footerOnForest};text-align:center;padding-top:${provenancePad}px;">${provenance}</td></tr>
${POSTAL_ROW}
${UNSUB_ROW}`;
}

// Same styling as the shared signature(), with the words these emails always closed on.
function closingBlock(): string {
  return `<p style="font-family:Georgia,serif;font-size:16px;line-height:1.6;color:${BRAND.text};margin:24px 0 4px 0;">We'll be in touch soon.</p>
<p style="font-family:Georgia,serif;font-size:16px;color:${BRAND.text};font-weight:bold;margin:0;">Camila Johnson</p>
<p style="font-family:Georgia,serif;font-size:14px;color:${BRAND.text};margin:4px 0 0 0;">The Eden Institute</p>`;
}

// 2026-10-14 (founder-approved, /freebies audit problem 5): the free-week emails link ONE
// download page per band instead of three raw PDF URLs. Some phone mail apps open links in
// a built-in browser that cannot show a PDF, which is how a Starter Unit buyer got a blank
// white screen on 2026-09-05 (fixed for the Starter Unit in PR #455). The page lists the
// same three files and explains the blank-screen fix: web/components/FreeWeekDownloads.astro.
// The old three-button stack (buttonStack) went with this change.
const SPROUTS_WEEK1_URL = 'https://edeninstitute.health/freebies/sprouts-week-1';
const SEEDLINGS_WEEK1_URL = 'https://edeninstitute.health/freebies/seedlings-week-1';

// Hidden preview text: the line inboxes show under the subject (draft 2026-10-14).
function preheader(text: string): string {
  return `<div style="display:none;max-height:0;overflow:hidden;mso-hide:all;">${text}</div>`;
}

function magnetWrapper(body: string): string {
  return emailShell(
    body,
    footerRows(
      "You're receiving this because you signed up at edeninstitute.health. No spam, ever.",
      'The Eden Institute | edeninstitute.health',
    ),
    // 2026-11-27 (landing-page deep dive, founder go-ahead "make all fixes now"): the welcome is the most-opened
    // email and its one job is opening Week 1, so the Shop Medicinal Herbs card no longer rides along.
    { shopCard: false },
  );
}

// The Eden's Table fallback welcome: any edens_table signup that is not a free
// week or a band waitlist. Rewritten 2026-09-24. It used to say the curriculum was
// still being built, carried a waitlist subject, and sent families to the adult
// course. Both elementary years are on sale now, so it welcomes them to Eden's
// Table, gives the founder's start rule (web/components/BandChooser.astro) and
// links the free week, the band chooser and the printed years. Same chrome,
// closing and footer as before.
const LINK_STYLE = `color:${BRAND.forest};text-decoration:underline;`;
function link(text: string, url: string): string {
  return `<a href="${url}" style="${LINK_STYLE}">${text}</a>`;
}
const FREEBIES_URL = 'https://edeninstitute.health/freebies';

export function buildHomeschoolEmail(firstName: string): { subject: string; html: string } {
  const body = `
${p(`Hi ${firstName},`)}
${p("Welcome to Eden's Table. I am so glad you are here.")}
${p("Eden's Table is a Christ-centered homeschool herbalism curriculum, one plant a week, woven through Scripture, science and the rhythms of your own kitchen table. Two years are finished and ready now: <strong>Sprouts</strong> for kindergarten through second grade, and <strong>Seedlings</strong> for grades 3 to 5. They teach different plants, thirty-six each, so nothing repeats.")}
${p('Not sure where to start? Here is what I tell every family. Children in kindergarten through second grade start with Sprouts. Children in grades 3 to 5 who are new to herbs start with Sprouts too, because its plants are the ones Seedlings builds on. If they already know the basics, they can go straight to Seedlings. And if you have children in both, teach Sprouts to everyone together first.')}
${brandButton('See where to start', 'https://edeninstitute.health/homeschool#choose-band')}
${p(`${link('Week 1 of both years is free', FREEBIES_URL)}, if you would like to try before anything else. When you are ready for the whole year, it comes in three printed books, the Teacher&rsquo;s Guide, the Student Notebook and the Read-Aloud Storybook, all thirty-six weeks, for $249 plus $12 shipping: ${link('Sprouts', 'https://edeninstitute.health/books#buy')} or ${link('Seedlings', 'https://edeninstitute.health/books#seedlings')}.`)}
${goldDivider()}
${closingBlock()}`;
  return {
    subject: "Welcome to Eden's Table",
    html: emailShell(body, footerRows("You're receiving this because you signed up at edeninstitute.health.", null)),
  };
}

export function buildSproutsMagnetEmail(firstName: string): { subject: string; html: string } {
  const body = `
${preheader('Five days with lavender, ready to print tonight.')}
${p(`Hi ${firstName},`)}
${p('Thank you for stepping into this work with us. What follows is a real week of curriculum: Week 1 of Sprouts, the band built for kindergarten through second grade. Not a sample stripped of substance. Five days with Lavender, a story your child will remember, and the small daily rhythms that turn a kitchen counter into a place of formation.')}
${goldDivider()}
${heading('YOUR THREE DOWNLOADS: SPROUTS WEEK 1 (LAVENDER)')}
${p('All three are on one page: Meet the Family (the read-aloud), the Teacher&rsquo;s Guide and the Student Notebook. Open them or save them to your device, and come back to the page any time.')}
${brandButton('OPEN YOUR WEEK 1 DOWNLOADS', SPROUTS_WEEK1_URL)}
${goldDivider()}
${heading('THIS IS A WHOLE WEEK')}
${p('Lavender is Week 1 of the curriculum exactly as it is taught. Five full days, the same pages families teach from all year, and it stands on its own. Everything you need to teach these five days is in the guide and the notebook. Teach it whenever the week suits you. Tomorrow morning I will send you a short note on how to get started, and in about a week I will check in to see how it went.')}
${p(`If you have children in grades 3 to 5 who already know the basics of herbs, they can start with Seedlings, the next thirty-six plants. ${link('Its Week 1 is free too', FREEBIES_URL)}.`)}
${closingBlock()}
${p(`P.S. Lavender is the first of nine weeks in the $39 Sprouts Starter. When your kids ask for the next plant, it's chamomile: ${link('see Weeks 1 to 9', 'https://edeninstitute.health/starter')}.`)}`;
  return { subject: 'Your Sprouts Week 1 (Lavender) is ready', html: magnetWrapper(body) };
}

export function buildSeedlingsMagnetEmail(firstName: string): { subject: string; html: string } {
  const body = `
${preheader('Five days with elderberry, ready to print tonight.')}
${p(`Hi ${firstName},`)}
${p('Thank you for stepping into this work with us. What follows is a real week of curriculum from Seedlings, our band for third through fifth graders. Seedlings is built for the child who has begun to ask <em>why</em> and <em>how</em>, the one who has outgrown a worksheet and is ready to track a hypothesis across a week. Week 1 starts with Elderberry.')}
${goldDivider()}
${heading('YOUR THREE DOWNLOADS: SEEDLINGS WEEK 1 (ELDERBERRY)')}
${p('All three are on one page: the Teacher&rsquo;s Guide, the Student Notebook and Story Seven, Be Still (the read-aloud). Open them or save them to your device, and come back to the page any time.')}
${brandButton('OPEN YOUR WEEK 1 DOWNLOADS', SEEDLINGS_WEEK1_URL)}
${goldDivider()}
${heading('THIS IS A WHOLE WEEK')}
${p('Elderberry is Week 1 of the curriculum exactly as it is taught. Five full days, the same pages families teach from all year, and it stands on its own. Everything you need to teach these five days is in the guide and the notebook. The read-aloud is a bonus: Story Seven, Be Still, the first story of the Seedlings year, which families read together in Week 2. Teach it whenever the week suits you. Tomorrow morning I will send you a short note on how to get started, and in about a week I will check in to see how it went.')}
${p(`New to herbs? Even with a child in grades 3 to 5, most families start with Sprouts, because its thirty-six plants are the ones Seedlings builds on. ${link('Sprouts Week 1 is free too', FREEBIES_URL)}.`)}
${closingBlock()}
${p(`P.S. Elderberry is the first of nine weeks in the $39 Seedlings Starter. When your kids ask for the next plant, it's tulsi: ${link('see Weeks 1 to 9', 'https://edeninstitute.health/starter/seedlings')}.`)}`;
  return { subject: 'Your Seedlings Week 1 (Elderberry) is ready', html: magnetWrapper(body) };
}

// Back to Eden free Chapter 1, 2026-09-25 (edeninstitute.health/back-to-eden). Delivers the
// sample PDF (cover, Chapter 1 with its Reflect & Apply questions, and the Go Deeper QR page)
// and points to the three editions. (It also pointed to the Tier 1 course until the course was
// retired 2026-10-14.) Voice rule: no em dashes.
// 2026-10-15: Email 1 of the Chapter 1 track (lead-track-templates.ts sends days 2, 4 and 6),
// so it gained preview text and one line saying a note follows in two days.
export function buildBackToEdenChapter1Email(firstName: string): { subject: string; html: string } {
  const body = `
${preheader('The chapter the whole book stands on, with questions to work through.')}
${p(`Hi ${firstName},`)}
${p('Thank you for asking for this. Chapter 1 of <em>Back to Eden</em> is below: The Life Force Has a Name. It is the chapter the whole book stands on, and it ends with the Reflect &amp; Apply questions, so keep a pen nearby.')}
${brandButton('READ CHAPTER 1', 'https://edeninstitute.health/lead-magnets/back-to-eden-chapter-1.pdf')}
${goldDivider()}
${heading('WHEN YOU WANT THE REST')}
${p(`The whole book comes three ways, in print or as an instant download: the paperback, the spiral Study &amp; Journal Edition with room to write beside every page, and the Study Guide that sits next to the paperback. ${link('See all three editions', 'https://edeninstitute.health/back-to-eden#editions')}.`)}
${p('In two days I will write again with the one line the whole chapter comes back to.')}
${closingBlock()}`;
  return { subject: 'Your free chapter of Back to Eden is here', html: magnetWrapper(body) };
}

// 2026-11-28: the free Introduction of Unschooled by Design, from /unschooled-by-design (source
// 'unschooled_intro', founder tap "Free Introduction"). The button opens a PAGE, not a PDF (a raw PDF
// shows a blank screen in mail-app browsers). The same sign-up is the book's launch-day list, so the
// email promises only that: one email the day the book is ready. Not on sale yet: no price, no date
// beyond 2027. The notebook lines are the approved Introduction's own.
/** `onSale` (UBD_SHOP_LIVE, 2026-12-28): from launch day the last section says the book is ready. */
export function buildUnschooledIntroEmail(firstName: string, opts: { onSale?: boolean } = {}): { subject: string; html: string } {
  const body = `
${preheader('Your child was not made to fit a curriculum. Here is where the book begins.')}
${p(`Hi ${firstName},`)}
${p('Thank you for asking for this. The Introduction to <em>Unschooled by Design</em> is ready for you: Starting With the Child. It walks through the four steps the whole book is built on, so grab a notebook. You are going to want to write some things down about your kids.')}
${brandButton('READ THE INTRODUCTION', 'https://edeninstitute.health/unschooled-by-design/introduction')}
${goldDivider()}
${heading(opts.onSale ? 'THE BOOK IS READY' : 'WHEN THE BOOK IS READY')}
${opts.onSale
    ? p(`The whole book is ready, as a paperback and as a PDF, sold only on our site. ${link('Here is what is inside', 'https://edeninstitute.health/unschooled-by-design')}.`)
    : p(`The whole book comes out in 2027, as a paperback and as a PDF, sold only on our site. You are on the list now, so I will email you the day it is ready. Until then, ${link('here is what is inside', 'https://edeninstitute.health/unschooled-by-design')}.`)}
${closingBlock()}`;
  return { subject: 'Your free Introduction to Unschooled by Design', html: magnetWrapper(body) };
}

// Cultivators (6-8) and Practitioners (9-12) waitlist welcome, 2026-09-24. Until
// then a band-waitlist signup got buildHomeschoolEmail, which calls the whole
// curriculum unbuilt and points at the adult course. The band descriptions are the
// /homeschool blurbs; the "start with Sprouts" turn is the founder's 2026-09-24
// direction. It promises only what is true: an email when the band has a date.
// Nothing about texts, because none are sent until the texting registration
// covers launch alerts.
const BAND_WAITLIST_COPY: Record<'cultivators' | 'practitioners', { name: string; grades: string; blurb: string }> = {
  cultivators: {
    name: 'Cultivators',
    grades: 'grades 6 to 8',
    blurb: 'Cultivators is the second pass at the 72 plants your child learns in Sprouts and Seedlings, this time through body patterns and terrain: why the same plant helps one person and not another, and how a garden becomes a remedy. It is planned for late 2027.',
  },
  practitioners: {
    name: 'Practitioners',
    grades: 'grades 9 to 12',
    blurb: 'Practitioners is the third pass at the 72 plants, at clinical depth. A high schooler who has grown up with these plants learns to reason about them the way a practitioner does. It is planned for 2028.',
  },
};

export function buildBandWaitlistEmail(firstName: string, band: 'cultivators' | 'practitioners'): { subject: string; html: string } {
  const c = BAND_WAITLIST_COPY[band];
  const body = `
${p(`Hi ${firstName},`)}
${p(`You are on the list for ${c.name}, our band for ${c.grades}. I will email you the moment it has a date.`)}
${p(c.blurb)}
${goldDivider()}
${heading('THE BEST WAY TO GET READY')}
${p(`Here is the part most families do not expect. ${c.name} goes back to the 72 plants your child meets in Sprouts and Seedlings, and goes deeper. So the best way to get ready is to start with those plants now. If herbs are new to your family, start with Sprouts, even with an older child. If your children already know the basics, Seedlings is the place.`)}
${brandButton('See where to start', 'https://edeninstitute.health/homeschool#choose-band')}
${p(`${link('Week 1 of both is free', FREEBIES_URL)}, if you would like to try before anything else.`)}
${closingBlock()}`;
  return { subject: `You are on the ${c.name} list`, html: magnetWrapper(body) };
}

// The weekly herb activity "You're in" note (2026-12-23, growth plan step 2 for the Biblically Rooted Nature Study
// group). Words: Camila, Lane 2 tap 16:22, "Use as written" (_shared/herb-activity.ts holds them). Its own list:
// resend-waitlist signs it with 'herb_activity', so its unsubscribe leaves only the Monday herb emails. The group
// link is Facebook's, so it carries no UTM tags. No button: the first activity comes in Monday's email.
export function buildHerbActivityWelcomeEmail(firstName: string): { subject: string; html: string } {
  const body = `
${p(`Hi ${firstName},`)}
${p(HERB_WELCOME.thanks)}
${p(`${HERB_WELCOME.groupLead} ${link(HERB_WELCOME.groupLink, HERB_GROUP_URL)}`)}
<p style="font-family:Georgia,serif;font-size:16px;line-height:1.6;color:${BRAND.text};margin:24px 0 4px 0;">${HERB_WELCOME.closing}</p>
<p style="font-family:Georgia,serif;font-size:16px;color:${BRAND.text};font-weight:bold;margin:0;">${HERB_WELCOME.name}</p>`;
  return { subject: HERB_WELCOME.subject, html: magnetWrapper(body) };
}

// Each Monday's herb activity email, sent by list-send to audience 'herb_activity' (2026-12-23). Subject and layout
// approved by Camila ("Use as written"): the opening and middle of that Monday's group post, word for word (the
// post's "tell us in the comments" line left out), the button, then the group link. The button opens the week's PAGE,
// never the file: some mail apps cannot show a PDF. This is a list email, so it carries list-send's unsubscribe
// placeholder, which list-send signs for the 'herb_activity' list. Rendered into row files by
// scripts/email_proofs/2026-12-23_herb_activity/render_herb_rows.ts (Biblical Herbalism folder).
export function buildHerbActivityWeekEmail(w: HerbWeek): { subject: string; html: string } {
  const body = `
${p(w.opening)}
${p(w.pages)}
${p(w.need)}
${brandButton(HERB_OPEN_BUTTON, herbPageUrl(w))}
${p(`${HERB_WELCOME.groupLead} ${link(HERB_WELCOME.groupLink, HERB_GROUP_URL)}`)}
<p style="font-family:Georgia,serif;font-size:16px;line-height:1.6;color:${BRAND.text};margin:24px 0 4px 0;">${HERB_WELCOME.closing}</p>
<p style="font-family:Georgia,serif;font-size:16px;color:${BRAND.text};font-weight:bold;margin:0;">${HERB_WELCOME.name}</p>`;
  return { subject: herbSubject(w), html: magnetWrapper(body).split('{{UNSUB_URL}}').join('{{{RESEND_UNSUBSCRIBE_URL}}}') };
}
