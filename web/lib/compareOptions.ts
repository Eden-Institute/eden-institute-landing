// web/lib/compareOptions.ts
//
// ONE set of facts for the four ways to get Eden's Table, used by both the shop chart cards (BandChooser) and
// the "Compare all four" table, so every option answers the same questions in the same words (Camila
// 2026-11-28: "there needs to be consistency in the information that's on the graph"). Same prices in both
// bands, so one table serves Sprouts and Seedlings.
//
// Sources (verified 2026-11-28 on origin/main / the live site):
// - $0 free week, five full lessons (freebies.astro "all five days of it"); $39 Starter, weeks 1 to 9;
//   $249 printed set + $12 shipping, at your door in about 2 to 3 weeks, extra Student Notebooks $39.99 each,
//   ships within the US only (/books, /homeschool cards).
// - 36 weeks = 180 daily lessons (books.astro, curriculum.astro), so 5 a week: Starter 9 weeks = 45 lessons.
// - Online Year: $149 a year, each sibling $29 a year, read online, Notebook pages printed at home, 12 months,
//   Canada and Australia too, "Everything you printed is yours to keep" (web/lib/onlineYearCopy.ts).
// - Starter: "Print as much of it as you like for your own household" (starter.astro FAQ), so a sibling costs
//   nothing extra. The free week is the same kind of PDF (assumed the same; not stated on /freebies).
// - Per week: $39/9, $149/36 (= the approved OY_SALES_LINES.perWeek $4.14), $249/36, shipping not included.
// - Available in: only the printed checkout restricts countries (shipping_address_collection US, create-checkout);
//   the Starter sells abroad (ET-1020, Canada); the Online Year order page offers US, Canada, Australia.
// - "Today" for all three digital options (each is in hand within minutes of ordering).

export type OptionKey = "free" | "starter" | "online" | "printed";

export interface OptionFacts {
  key: OptionKey;
  column: string;
  price: string;
  shipping: string;
  perWeek: string;
  extraChild: string;
  length: string;
  how: string;
  start: string;
  available: string;
  keep: string;
}

// Same format in every cell of a row (Camila 2026-11-28: "scan for consistency across information in all cells"):
// money rows lead with the dollar amount; "How you get it" is method (detail); "Available in" names the places,
// "only" where it is limited; per week = price / weeks, shipping not included (it has its own row).
export const OPTION_FACTS: readonly OptionFacts[] = [
  {
    key: "free",
    column: "Free Week",
    price: "$0",
    shipping: "None",
    perWeek: "$0",
    extraChild: "$0: print another Notebook",
    length: "1 week, 5 lessons",
    how: "Download (PDFs)",
    start: "Today",
    available: "Worldwide",
    keep: "Forever",
  },
  {
    key: "starter",
    column: "Starter Unit",
    price: "$39",
    shipping: "None",
    perWeek: "$4.33",
    extraChild: "$0: print another Notebook",
    length: "9 weeks, 45 lessons",
    how: "Download (PDFs)",
    start: "Today",
    available: "Worldwide",
    keep: "Forever",
  },
  {
    key: "online",
    column: "Online Year",
    price: "$149",
    shipping: "None",
    perWeek: "$4.14",
    extraChild: "$29: another child's year",
    length: "36 weeks, 180 lessons",
    how: "Online (Notebook pages print at home)",
    start: "Today",
    available: "US, Canada and Australia only",
    keep: "12 months",
  },
  {
    key: "printed",
    column: "Printed Curriculum",
    price: "$249",
    shipping: "$12",
    perWeek: "$6.92",
    extraChild: "$39.99: an extra Notebook",
    length: "36 weeks, 180 lessons",
    how: "Mailed (three printed books)",
    start: "In about 2 to 3 weeks",
    available: "US only",
    keep: "Forever",
  },
];

export const COMPARE_HEADING = "Compare all four";
export const COMPARE_COLUMNS = OPTION_FACTS.map((o) => o.column) as readonly string[];

/** Table rows, in the same order the cards list them. */
export const COMPARE_ROW_FIELDS: ReadonlyArray<{ label: string; field: keyof Omit<OptionFacts, "key" | "column"> }> = [
  { label: "Price", field: "price" },
  { label: "Shipping", field: "shipping" },
  { label: "Cost per week", field: "perWeek" },
  { label: "Each extra child", field: "extraChild" },
  { label: "Length", field: "length" },
  { label: "How you get it", field: "how" },
  { label: "When you can start", field: "start" },
  { label: "Available in", field: "available" },
  { label: "How long it's yours", field: "keep" },
];

export const COMPARE_ROWS = COMPARE_ROW_FIELDS.map((r) => ({
  label: r.label,
  cells: OPTION_FACTS.map((o) => o[r.field]),
}));

/** One note under the chart instead of a line on one card only. */
export const STARTER_CREDIT_NOTE = "Your $39 Starter comes off a full year later, printed or online.";
