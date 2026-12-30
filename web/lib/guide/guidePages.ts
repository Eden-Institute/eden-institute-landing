// Guide pages: one page per curriculum at /curriculum-finder/<slug> (punch #470, version 1 step 1).
//
// Decisions (Camila's taps, Wired_Quiz_Resource_Guide_App_Plan.md "Decisions"): address "Under the finder" =
// /curriculum-finder/<finderSlug(name)>; the finder stays the hub. Words come from two approved files only:
//   - the page template, Wired_Quiz_Resource_Guide_Copy.md section 3 (snapshot docs/wired-copy/, approved
//     2026-11-19 10:50 PM): headings, labels and the fixed lines in GUIDE_COPY below;
//   - the per-curriculum written sections, Wired_Quiz_Guide_Pages.md batches 1-9 (all approved), parsed at build
//     time from the committed copy web/lib/guide/guide-pages.md. Never retyped here.
// Everything else on a page is a database fact from curriculum_finder_list(). A missing fact reads
// "Not confirmed yet" (template rule), never a guess.
//
// Indexing guardrail (approved, copy section 1): a page goes into Google only with a checked price, a grade range,
// and pros AND cons from at least 2 independent sources (2+ distinct review domains, never the publisher's own
// site). Pages with no approved written sections are noindex too. The rest still render, noindex, out of the sitemap.
//
// The Wired quiz is DARK: every quiz line ("Not sure how your child is wired? ..." and the whole "How it fits
// your child" block) appears only when WIRED_IS_PUBLIC (supabase/functions/_shared/wired-launch.ts) is true.
import rawGuideMd from "./guide-pages.md?raw";
import { finderSlug, guidePath } from "../../components/islands/CurriculumFinder";
import { EDEN_TABLE_SHEET_IDS, FINDER_COPY, FINDER_TRUST, isHelpfulExtra, type FinderCurriculum } from "../curriculumFinder";
import { ESA_STATES } from "../esaStates";

export { guidePath };
export const GUIDE_ORIGIN = "https://edeninstitute.health";

/** The template's words (copy section 3), word for word. src/test/guidePages.test.ts checks each against the snapshot. */
export const GUIDE_COPY = {
  title: (name: string) => `${name}: Pros and Cons, Price, and Who It Fits`,
  snippet: (name: string, grades: string | null) =>
    grades
      ? `An honest look at ${name} for grades ${grades}: what moms like, what they find hard, what it costs, and the kids it tends to suit.`
      : `An honest look at ${name}: what moms like, what they find hard, what it costs, and the kids it tends to suit.`,
  atAGlance: "At a glance",
  glance: { grades: "Grades", subjects: "Subjects", approach: "Approach", faith: "Faith", prep: "Prep", price: "Price", siblings: "Siblings", freeToTry: "Free to try", esa: "ESA" },
  notConfirmed: "Not confirmed yet",
  esaSeeBelow: "See Using ESA funds below",
  why: "Why it's in our guide",
  kids: "Kids it tends to suit",
  quizSentence: "Not sure how your child is wired? Take the free 8-minute quiz.",
  /** The same sentence split for the link (only when WIRED_IS_PUBLIC): lead + linked part. */
  quizLead: "Not sure how your child is wired?",
  quizLinkText: "Take the free 8-minute quiz.",
  whoElse: "Who may want something else",
  moms: "What moms say",
  momsLike: "What moms like:",
  momsHard: "What moms find hard:",
  pulledFrom: "Pulled together from",
  neverTestimonials: "Never from a publisher's own testimonials.",
  costs: "What it costs",
  checkedOn: (date: string) => `Checked ${date}. Prices change, so check before you buy.`,
  /** The hub's approved line for an unconfirmed price ("Each curriculum in the list"). */
  priceSeePublisher: "Price: see the publisher",
  freeToTry: "Free to try",
  tryFree: "Try it free",
  esa: "Using ESA funds",
  esaYes: "Yes, by the program's own rules (often reimbursed with an itemized receipt):",
  esaSeeGuide: "See your state's guide for how to pay.",
  whereToBuy: "Where to buy",
  fromPublisher: "From the publisher:",
  otherSellers: "Other sellers we found:",
  similar: "Similar picks",
  howItFits: "How it fits your child",
  howItFitsLine: (bookNoun: string) =>
    `Every child is wired differently, so the same ${bookNoun} can be a joy for one child and a slog for another. The free quiz shows your child's top matches. The Learner Blueprint ($19) ranks every curriculum in this guide for your child, subject by subject.`,
  sources: "Sources and checking",
  factsFrom: (site: string, date: string) => `Facts from ${site}, checked ${date}.`,
  prosConsFrom: (sources: string) => `Pros and cons from ${sources}.`,
  /** The md's own label for the batch 9 (round 4) approved family notes. */
  familyNote: "Family note",
  /** Free-to-try labels, approved hub copy section 2 "Free-to-try labels". */
  freeLabels: { samples: "Free samples", free_trial: "Free trial", free_lessons: "Free lessons", placement_test: "Free placement test", fully_free: "Completely free" } as Record<string, string>,
  /** Faith labels, approved hub copy section 2 ("[Christian / Christian-friendly / Secular and neutral]"). */
  faith: { "Christian (explicit)": "Christian", "Christian-friendly": "Christian-friendly", "Secular / neutral": "Secular and neutral" } as Record<string, string>,
};

/**
 * NEW words (not in an approved file), PENDING Camila's review: the visible way back to the finder that the
 * installed app needs (plan "Gotchas": the app window has no back button). Kept to one short line.
 */
export const GUIDE_NEW_WORDS = {
  backToFinder: "Back to the curriculum finder",
};

// ----------------------------------------------------------------------------------------------------------
// The approved written sections (Wired_Quiz_Guide_Pages.md), parsed.

export interface GuideEntry {
  /** The id as written in the md heading (C035, or c01 for batch 9 candidates). */
  mdId: string;
  /** Workbook sheet id the entry belongs to (batch 9 candidates mapped through the md's own "Sheet ids" line). */
  sheetId: string;
  mdName: string;
  cut: boolean;
  why: string | null;
  kids: string | null;
  whoElse: string[];
  similar: string[];
  /** Batch 9 only: the approved family-facing note (null when kept without a note). */
  familyNote: string | null;
}

const SECTION_LABELS: Record<string, "why" | "kids" | "whoElse" | "similar" | "familyNote"> = {
  "Why it's in our guide:": "why",
  "Kids it tends to suit:": "kids",
  "Who may want something else:": "whoElse",
  "Similar picks:": "similar",
  "Family note:": "familyNote",
};

export function parseGuideMd(md: string): GuideEntry[] {
  const text = md.replace(/\r\n/g, "\n").replace(/^<!--[\s\S]*?-->\n/, "");
  // Batch 9 header: "c01=C153, c02=C154, ..." (the fill step's own mapping, approved 2026-11-25).
  const candidateIds: Record<string, string> = {};
  for (const m of text.matchAll(/\b(c\d{2})=(C\d{3})\b/g)) candidateIds[m[1]] = m[2];

  const entries: GuideEntry[] = [];
  let cur: GuideEntry | null = null;
  let list: "whoElse" | "similar" | null = null;
  for (const line of text.split("\n")) {
    const head = line.match(/^### ([Cc]\d+) (.+)$/);
    if (head) {
      const mdId = head[1];
      cur = { mdId, sheetId: candidateIds[mdId] ?? mdId, mdName: head[2].trim(), cut: false, why: null, kids: null, whoElse: [], similar: [], familyNote: null };
      entries.push(cur);
      list = null;
      continue;
    }
    if (!cur) continue;
    if (/^#{1,2} /.test(line)) { cur = null; list = null; continue; } // a batch heading ends the entry
    if (/^CUT by /.test(line)) { cur.cut = true; continue; }
    const label = line.match(/^\*\*([^*]+)\*\*\s*(.*)$/);
    if (label) {
      const key = SECTION_LABELS[label[1].trim()];
      list = null;
      if (!key) { cur = null; continue; } // "**Cut (6):**" and other notes after the last entry
      if (key === "whoElse" || key === "similar") { list = key; continue; }
      const body = label[2].trim();
      if (key === "familyNote") cur.familyNote = /^none\b/i.test(body) ? null : body;
      else cur[key] = body;
      continue;
    }
    if (list && line.startsWith("- ")) { cur[list].push(line.slice(2).trim()); continue; }
    if (line.trim() === "") continue;
    // Anything else (approval notes in parentheses, Status lines) is a note for us, never page copy.
    list = null;
  }
  return entries;
}

export const GUIDE_ENTRIES: GuideEntry[] = parseGuideMd(rawGuideMd);

/** The approved written sections for one finder row, or null (cut, or never written). */
export function guideEntryFor(sheetId: string, entries: GuideEntry[] = GUIDE_ENTRIES): GuideEntry | null {
  const e = entries.find((x) => x.sheetId === sheetId && !x.cut);
  return e ?? null;
}

/** Has the four written sections (batches 1-8) or an approved family note entry (batch 9). */
export function hasWrittenSections(e: GuideEntry | null): boolean {
  if (!e) return false;
  return !!(e.why && e.kids && e.whoElse.length && e.similar.length) || e.mdId.startsWith("c");
}

// ----------------------------------------------------------------------------------------------------------
// Which rows get a page, and which are indexable.

/** Every row the finder shows gets a page, except the two coming-soon Eden's Table sets (not curricula yet). */
export function guideRows<T extends { coming_soon: boolean }>(rows: T[]): T[] {
  return rows.filter((r) => !r.coming_soon);
}

const TWO_LEVEL_SUFFIXES = new Set(["com.au", "org.au", "net.au", "co.uk", "org.uk", "co.nz"]);
/** "mail.cathyduffyreviews.com" -> "cathyduffyreviews.com"; "spelfabet.com.au" stays. */
export function registrableDomain(url: string | null | undefined): string | null {
  if (!url) return null;
  let host: string;
  try { host = new URL(url).hostname.toLowerCase(); } catch { return null; }
  const parts = host.split(".").filter(Boolean);
  if (parts.length <= 2) return parts.join(".");
  const lastTwo = parts.slice(-2).join(".");
  return TWO_LEVEL_SUFFIXES.has(lastTwo) ? parts.slice(-3).join(".") : lastTwo;
}

/** Where an affiliate link really goes (CJ links carry it in ?url=), else the link itself. */
export function linkTarget(link: string | null): string | null {
  if (!link) return null;
  try {
    const inner = new URL(link).searchParams.get("url");
    return inner && /^https?:\/\//.test(inner) ? inner : link;
  } catch { return null; }
}

/** The publisher's own domains, as far as the row shows them: its own link (when not affiliate) and its free-try page. */
export function publisherDomains(r: Pick<FinderCurriculum, "link" | "is_affiliate" | "free_trial_url">): Set<string> {
  const out = new Set<string>();
  for (const u of [r.is_affiliate ? null : r.link, r.free_trial_url]) {
    const d = registrableDomain(u);
    if (d) out.add(d);
  }
  return out;
}

/**
 * Is this review domain the publisher's own? Yes when the row links it (own link or free-try page), or when the
 * domain's name is spelled out in the publisher or product name ("forums.welltrainedmind.com" for Well-Trained
 * Mind Press, whose free sample sits on amazonaws.com; "simplycharlottemason.com" for Simply Charlotte Mason).
 */
export function isPublisherOwned(domain: string, r: Pick<FinderCurriculum, "link" | "is_affiliate" | "free_trial_url"> & { publisher?: string | null; name?: string }): boolean {
  if (publisherDomains(r).has(domain)) return true;
  const label = domain.split(".")[0].replace(/[^a-z0-9]/g, "");
  if (label.length < 5) return false;
  const words = `${r.publisher ?? ""} ${r.name ?? ""}`.toLowerCase().replace(/[^a-z0-9]/g, "");
  return words.includes(label);
}

/** Distinct independent review domains behind the pros and cons (publisher's own site never counts). */
export function independentSourceDomains(r: Pick<FinderCurriculum, "mom_sources" | "link" | "is_affiliate" | "free_trial_url"> & { publisher?: string | null; name?: string }): string[] {
  const out = new Set<string>();
  for (const s of r.mom_sources ?? []) {
    const d = registrableDomain(s.url);
    if (d && !isPublisherOwned(d, r)) out.add(d);
  }
  return [...out];
}

export type NoindexReason = "no checked price" | "no grade range" | "no pros" | "no cons" | "fewer than 2 independent review sources" | "no approved written sections";

export function noindexReasons(r: FinderCurriculum, entry: GuideEntry | null): NoindexReason[] {
  const reasons: NoindexReason[] = [];
  if (!((r.price_cents !== null || r.completely_free) && r.last_verified_at)) reasons.push("no checked price");
  if (r.grade_min === null || r.grade_max === null) reasons.push("no grade range");
  if (!r.mom_pros?.length) reasons.push("no pros");
  if (!r.mom_cons?.length) reasons.push("no cons");
  if (independentSourceDomains(r).length < 2) reasons.push("fewer than 2 independent review sources");
  if (!hasWrittenSections(entry)) reasons.push("no approved written sections");
  return reasons;
}

export function isIndexable(r: FinderCurriculum, entry: GuideEntry | null = guideEntryFor(r.sheet_id)): boolean {
  return noindexReasons(r, entry).length === 0;
}

/** The sitemap's guide paths: indexable pages only. */
export function indexableGuidePaths(rows: FinderCurriculum[]): string[] {
  return guideRows(rows).filter((r) => isIndexable(r)).map((r) => guidePath(r.name));
}

// ----------------------------------------------------------------------------------------------------------
// Display helpers (facts only).

const grade = (g: number) => (g === 0 ? "K" : String(g));
export function gradesText(r: Pick<FinderCurriculum, "grade_min" | "grade_max">): string | null {
  if (r.grade_min === null || r.grade_max === null) return null;
  return r.grade_min === r.grade_max ? grade(r.grade_min) : `${grade(r.grade_min)} to ${grade(r.grade_max)}`;
}

/**
 * The page name: the finder name, minus a trailing "(...)" that only repeats the publisher, because the line under
 * the heading already says "from [Publisher]" (template: "Horizons Math", "from Alpha Omega Publications (AOP)").
 * Anything else in parentheses stays ("Signing Time (ASL)", "Code.org (free)").
 */
export function guideName(r: Pick<FinderCurriculum, "name" | "publisher">): string {
  const m = r.name.match(/^(.*\S)\s*\(([^()]+)\)$/);
  if (m && r.publisher && r.publisher.toLowerCase().includes(m[2].toLowerCase())) return m[1];
  return r.name;
}

function joinList(xs: string[]): string {
  if (xs.length <= 1) return xs.join("");
  if (xs.length === 2) return `${xs[0]} and ${xs[1]}`;
  return `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`;
}

/** "Math curriculum for grades K to 8, from Alpha Omega Publications (AOP)" (template). Extras say their type. */
export function subheading(r: FinderCurriculum): string {
  const subj = joinList(r.subjects ?? []);
  // A Helpful extra says its own type ("Math app", "Bible video library"); type "Other" says nothing extra.
  const kind = isHelpfulExtra(r) ? (r.resource_type === "Other" ? "" : (r.resource_type as string).toLowerCase()) : "curriculum";
  const g = gradesText(r);
  const gradesPart = g ? ` for ${r.grade_min === r.grade_max ? "grade" : "grades"} ${g}` : "";
  const lead = [subj, kind].filter(Boolean).join(" ");
  if (!lead) return `${gradesPart.trim().replace(/^f/, "F")}${r.publisher ? `${gradesPart ? ", from" : "From"} ${r.publisher}` : ""}`;
  return `${lead}${gradesPart}${r.publisher ? `, from ${r.publisher}` : ""}`;
}

export function money(cents: number): string {
  return cents % 100 === 0 ? `$${(cents / 100).toLocaleString("en-US")}` : `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** The price fact: "$120, per subject per year", "Completely free", "Free", or null when not confirmed. */
export function priceFact(r: Pick<FinderCurriculum, "completely_free" | "price_cents" | "price_basis">): string | null {
  if (r.completely_free) return FINDER_COPY.free;
  if (r.price_cents === null) return null;
  if (r.price_cents === 0 && r.price_basis === "Free") return "Free";
  return `${money(r.price_cents)}${r.price_basis ? `, ${r.price_basis.toLowerCase()}` : ""}`;
}

/** "Nov 19, 2026" (template date style), UTC because the workbook stores midnight UTC. */
export function checkedDate(iso: string | null): string | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return null;
  return new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

export function domainLabel(url: string | null): string | null {
  if (!url) return null;
  try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return null; }
}

/** Our own site: link it by path so it stays inside the installed app window (and never carries a UTM). */
export function hrefFor(url: string): string {
  try {
    const u = new URL(url);
    if (u.hostname === "edeninstitute.health" || u.hostname === "www.edeninstitute.health") return `${u.pathname}${u.search}${u.hash}` || "/";
  } catch { /* fall through */ }
  return url;
}

/** Short link text for a source URL: "aop.com/pages/horizons-samples". */
export function shortUrl(url: string): string {
  try {
    const u = new URL(url);
    return `${u.hostname.replace(/^www\./, "")}${u.pathname === "/" ? "" : u.pathname.replace(/\/$/, "")}`;
  } catch { return url; }
}

const US_STATES: Record<string, string> = {
  AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California", CO: "Colorado", CT: "Connecticut", DE: "Delaware",
  FL: "Florida", GA: "Georgia", HI: "Hawaii", ID: "Idaho", IL: "Illinois", IN: "Indiana", IA: "Iowa", KS: "Kansas", KY: "Kentucky",
  LA: "Louisiana", ME: "Maine", MD: "Maryland", MA: "Massachusetts", MI: "Michigan", MN: "Minnesota", MS: "Mississippi", MO: "Missouri",
  MT: "Montana", NE: "Nebraska", NV: "Nevada", NH: "New Hampshire", NJ: "New Jersey", NM: "New Mexico", NY: "New York",
  NC: "North Carolina", ND: "North Dakota", OH: "Ohio", OK: "Oklahoma", OR: "Oregon", PA: "Pennsylvania", RI: "Rhode Island",
  SC: "South Carolina", SD: "South Dakota", TN: "Tennessee", TX: "Texas", UT: "Utah", VT: "Vermont", VA: "Virginia", WA: "Washington",
  WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming",
};

/** Our /esa state pages that exist: every ESA_STATES page, plus the fixed /esa/florida page. */
export function esaStatePages(): Record<string, string> {
  const out: Record<string, string> = { Florida: "/esa/florida" };
  for (const s of ESA_STATES) out[s.state] = `/esa/${s.slug}`;
  return out;
}

export function esaYesList(codes: string[]): { name: string; href: string | null }[] {
  const pages = esaStatePages();
  return codes
    .map((c) => US_STATES[c] ?? c)
    .sort((a, b) => a.localeCompare(b))
    .map((name) => ({ name, href: pages[name] ?? null }));
}

// ----------------------------------------------------------------------------------------------------------
// Similar picks: each approved line, with the pick's name linked to its own guide page. A pick that is not an
// approved finder row drops (approved rule, batch 1 status line).

export interface SimilarPick {
  /** Segments to render in order; a segment with href is a link. */
  parts: { text: string; href?: string }[];
  /** An Eden's Table pick whose line does not already say "Ours" gets the label. */
  addOurs: boolean;
}

function nameCandidates(name: string): string[] {
  const out = new Set<string>([name]);
  const m = name.match(/^(.*\S)\s*\(([^()]+)\)$/);
  const base = m ? m[1] : name;
  out.add(base);
  if (m) out.add(`${m[2]} ${base}`); // "Exploring Government (Notgrass)" -> "Notgrass Exploring Government"
  for (const part of base.split(" / ")) out.add(part.trim());
  out.add(name.split(" (")[0]);
  return [...out].filter((c) => c.length >= 3);
}

export function resolveSimilar(line: string, rows: FinderCurriculum[]): SimilarPick | null {
  const i = line.indexOf(": ");
  if (i < 0) return null;
  const lead = line.slice(0, i + 2);
  const rest = line.slice(i + 2);
  const shown = guideRows(rows);
  // "Eden's Table (Ours: Sprouts for K to 2, Seedlings for 3 to 5)." links each band to its own page.
  if (rest.startsWith("Eden's Table")) {
    const bands = [["Sprouts", "C031"], ["Seedlings", "C032"]] as const;
    const parts: { text: string; href?: string }[] = [{ text: lead }];
    let tail = rest;
    let linked = 0;
    for (const [word, sid] of bands) {
      const row = shown.find((r) => r.sheet_id === sid);
      const at = tail.indexOf(word);
      if (!row || at < 0) continue;
      parts.push({ text: tail.slice(0, at) }, { text: word, href: guidePath(row.name) });
      tail = tail.slice(at + word.length);
      linked++;
    }
    if (!linked) return null;
    parts.push({ text: tail });
    return { parts: parts.filter((p) => p.text), addOurs: !/\bOurs\b/.test(line) };
  }
  let best: { cand: string; row: FinderCurriculum } | null = null;
  for (const row of shown) {
    for (const cand of nameCandidates(row.name)) {
      // Whole names only: "Abeka (K to 12)" matches "Abeka", never a longer word that starts the same.
      const next = rest.charAt(cand.length);
      if (rest.startsWith(cand) && !/[A-Za-z0-9]/.test(next) && (!best || cand.length > best.cand.length)) best = { cand, row };
    }
  }
  if (!best) return null;
  return {
    parts: [{ text: lead }, { text: best.cand, href: guidePath(best.row.name) }, { text: rest.slice(best.cand.length) }],
    addOurs: EDEN_TABLE_SHEET_IDS.includes(best.row.sheet_id) && !/\bOurs\b/.test(line),
  };
}

// ----------------------------------------------------------------------------------------------------------
// The page model: everything the .astro page renders, decided here so the gates can be tested.

export interface GuidePageModel {
  slug: string;
  path: string;
  canonical: string;
  name: string;
  title: string;
  description: string;
  subheading: string;
  indexable: boolean;
  noindexReasons: NoindexReason[];
  ours: boolean;
  glance: { label: string; value: string }[];
  why: string | null;
  /** The kids line with the quiz sentence taken out; `kidsQuiz` says whether to add it back as a link. */
  kids: string | null;
  kidsQuiz: boolean;
  whoElse: string[];
  familyNote: string | null;
  moms: { pros: string[]; cons: string[]; sources: { title: string; url: string }[]; note: string | null } | null;
  cost: { price: string | null; covers: string | null; checked: string | null };
  freeToTry: { label: string; note: string | null; url: string | null } | null;
  esaYes: { name: string; href: string | null }[];
  buy: { publisher: { label: string; href: string } | null; others: { label: string; href: string; affiliate: boolean }[] };
  similar: SimilarPick[];
  /** Only when WIRED_IS_PUBLIC. */
  howItFits: string | null;
  sources: { factsLine: string | null; prosConsLine: string | null; links: { text: string; href: string }[] };
}

export function buildGuidePage(r: FinderCurriculum, rows: FinderCurriculum[], opts: { wiredPublic: boolean; entry?: GuideEntry | null }): GuidePageModel {
  const entry = opts.entry !== undefined ? opts.entry : guideEntryFor(r.sheet_id);
  const written = hasWrittenSections(entry) ? entry : null;
  const name = guideName(r);
  const g = gradesText(r);
  const path = guidePath(r.name);
  const reasons = noindexReasons(r, entry);
  const price = priceFact(r);
  const checked = checkedDate(r.last_verified_at);
  const NC = GUIDE_COPY.notConfirmed;
  const freeLabel = r.completely_free ? GUIDE_COPY.freeLabels.fully_free : r.free_trial_type ? GUIDE_COPY.freeLabels[r.free_trial_type] ?? null : null;

  const kidsRaw = written?.kids ?? null;
  const hadQuiz = !!kidsRaw && kidsRaw.includes(GUIDE_COPY.quizSentence);
  const kids = kidsRaw ? kidsRaw.replace(GUIDE_COPY.quizSentence, "").trim() : null;

  const target = linkTarget(r.link);
  const ownLink = r.link && !r.is_affiliate ? r.link : null;
  const publisherSite = ownLink ? domainLabel(ownLink) : null;

  const independent = new Set(independentSourceDomains(r));
  const momSources = (r.mom_sources ?? []).filter((s) => {
    const d = registrableDomain(s.url);
    return !!d && independent.has(d);
  }).map((s) => ({ title: s.title || domainLabel(s.url) || s.url, url: s.url.replace("//mail.cathyduffyreviews.com/", "//cathyduffyreviews.com/") })); // the mail. address no longer opens

  const subjects = r.subjects ?? [];
  const bookNoun = subjects.length === 1 ? `${subjects[0].toLowerCase()} book` : "curriculum";

  const links: { text: string; href: string }[] = [];
  if (ownLink) links.push({ text: shortUrl(ownLink), href: hrefFor(ownLink) });
  if (r.free_trial_url && r.free_trial_url !== ownLink) links.push({ text: shortUrl(r.free_trial_url), href: hrefFor(r.free_trial_url) });
  for (const s of momSources) links.push({ text: s.title, href: s.url });

  return {
    slug: finderSlug(r.name),
    path,
    canonical: `${GUIDE_ORIGIN}${path}`,
    name,
    title: GUIDE_COPY.title(name),
    description: GUIDE_COPY.snippet(name, g),
    subheading: subheading(r),
    indexable: reasons.length === 0,
    noindexReasons: reasons,
    ours: EDEN_TABLE_SHEET_IDS.includes(r.sheet_id),
    glance: [
      { label: GUIDE_COPY.glance.grades, value: g ?? NC },
      { label: GUIDE_COPY.glance.subjects, value: subjects.length ? subjects.join(", ") : NC },
      { label: GUIDE_COPY.glance.approach, value: [r.approach, r.approach_secondary].filter(Boolean).join(", ") || NC },
      { label: GUIDE_COPY.glance.faith, value: (r.faith_alignment && (GUIDE_COPY.faith[r.faith_alignment] ?? r.faith_alignment)) || NC },
      { label: GUIDE_COPY.glance.prep, value: r.prep_load ?? NC },
      { label: GUIDE_COPY.glance.price, value: price ?? NC },
      // multi_age defaults to false in the table, so false is "not confirmed", never "No".
      { label: GUIDE_COPY.glance.siblings, value: r.multi_age ? "Yes" : NC },
      { label: GUIDE_COPY.glance.freeToTry, value: freeLabel ?? NC },
      { label: GUIDE_COPY.glance.esa, value: GUIDE_COPY.esaSeeBelow },
    ],
    why: written?.why ?? null,
    kids,
    kidsQuiz: hadQuiz && opts.wiredPublic,
    whoElse: written?.whoElse ?? [],
    familyNote: written?.familyNote ?? null,
    moms: r.mom_pros?.length || r.mom_cons?.length ? { pros: r.mom_pros ?? [], cons: r.mom_cons ?? [], sources: momSources, note: null /* 2026-11-28 founder tap "Hide them": mom_note reads like an internal research note; guide pages show pros, cons and linked sources only (the finder is unchanged) */ } : null,
    cost: { price, covers: price && !r.completely_free ? r.price_covers : null, checked },
    freeToTry: freeLabel ? { label: freeLabel, note: r.free_trial_note, url: r.free_trial_url } : null,
    esaYes: esaYesList(r.esa_yes_states ?? []),
    buy: {
      publisher: ownLink ? { label: domainLabel(ownLink) as string, href: hrefFor(ownLink) } : null,
      others: r.is_affiliate && r.link ? [{ label: domainLabel(target) ?? domainLabel(r.link) ?? r.link, href: r.link, affiliate: true }] : [],
    },
    similar: (written?.similar ?? []).map((l) => resolveSimilar(l, rows)).filter((x): x is SimilarPick => !!x),
    howItFits: opts.wiredPublic ? GUIDE_COPY.howItFitsLine(bookNoun) : null,
    sources: {
      factsLine: checked ? (publisherSite ? GUIDE_COPY.factsFrom(publisherSite, checked) : `Facts checked ${checked}.`) : null,
      prosConsLine: momSources.length ? GUIDE_COPY.prosConsFrom(joinList(momSources.map((s) => s.title))) : null,
      links,
    },
  };
}

/** Every visible string in a page model, for the em dash and quiz-link guards. */
export function visibleStrings(m: GuidePageModel): string[] {
  return [
    m.title, m.description, m.name, m.subheading,
    ...m.glance.flatMap((x) => [x.label, x.value]),
    m.why, m.kids, ...m.whoElse, m.familyNote,
    ...(m.moms ? [...m.moms.pros, ...m.moms.cons, ...m.moms.sources.map((s) => s.title), m.moms.note] : []),
    m.cost.price, m.cost.covers, m.cost.checked,
    m.freeToTry?.label, m.freeToTry?.note,
    ...m.esaYes.map((s) => s.name),
    ...m.similar.flatMap((s) => s.parts.map((p) => p.text)),
    m.howItFits, m.sources.factsLine, m.sources.prosConsLine,
    ...m.sources.links.map((l) => l.text),
  ].filter((s): s is string => typeof s === "string");
}

/** All hrefs in a page model (for the "no /wired while dark" guard). */
export function modelHrefs(m: GuidePageModel): string[] {
  return [
    ...m.esaYes.map((s) => s.href),
    m.freeToTry?.url,
    m.buy.publisher?.href,
    ...m.buy.others.map((o) => o.href),
    ...m.similar.flatMap((s) => s.parts.map((p) => p.href)),
    ...m.sources.links.map((l) => l.href),
    ...(m.moms ? m.moms.sources.map((s) => s.url) : []),
  ].filter((s): s is string => typeof s === "string");
}

export { FINDER_TRUST };
