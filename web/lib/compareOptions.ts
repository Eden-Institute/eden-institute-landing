// web/lib/compareOptions.ts
//
// The "Compare all four" table under the band cards on /homeschool (Camila 2026-11-28: "now there are so many
// options and they should see them all side by side"; tap "/homeschool, under the cards", approving the table as
// previewed). The same prices in both bands, so one table serves Sprouts and Seedlings.
// Sources: $0 free week / $39 Starter weeks 1-9 / $249 printed set + $12 shipping, 2 to 3 weeks, about $7 a week
// (the /homeschool cards and /books); Online Year $149 a year, $29 per sibling, 12 months, no automatic renewal,
// Canada and Australia (web/lib/onlineYearCopy.ts); printed sets ship within the US only; the Starter is sold as a
// download outside the US (ET-1020, Canada); the $39 credit counts toward the printed set or the Online Year
// (web/lib/onlineYearCopy.ts starterCreditLineOnSale). Per week (her ask 11/28): $39/9, $149/36 (= the approved
// OY_SALES_LINES.perWeek $4.14), $249/36; shipping not included.

export const COMPARE_HEADING = "Compare all four";
export const COMPARE_COLUMNS = ["Free Week", "Starter Unit", "Online Year", "Printed Curriculum"] as const;

export const COMPARE_ROWS: ReadonlyArray<{ label: string; cells: readonly [string, string, string, string] }> = [
  { label: "Price", cells: ["$0", "$39", "$149 a year, $29 per sibling", "$249 + $12 shipping"] },
  { label: "Per week", cells: ["Free", "About $4.33 (9 weeks)", "About $4.14", "About $6.92 + shipping"] },
  { label: "How much", cells: ["Week 1, 5 lessons", "Weeks 1 to 9", "All 36 weeks", "All 36 weeks"] },
  { label: "How you get it", cells: ["PDFs in your inbox", "Instant download", "On screen; print Notebook pages", "Three printed books, mailed"] },
  { label: "Start", cells: ["Today", "Tonight", "Today", "In about 2 to 3 weeks"] },
  { label: "Outside the US", cells: ["Yes", "Yes", "Canada and Australia", "US only"] },
  { label: "Good to know", cells: ["", "$39 comes off a full year later", "12 months, no auto renewal", "Extra Notebooks $39.99 each"] },
];
