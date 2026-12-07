// node scripts/check-no-skipped-tests.mjs <vitest json report>
//
// The nightly live-data run (.github/workflows/nightly-live.yml) must actually RUN every test.
// A test that reads live rows skips itself when the keys are missing (describe.skipIf), and a
// skip looks green: src/test/guidePages.test.ts failed on live data from 11/24 to 12/6 while
// every gate showed it as "1 skipped". So here a skipped or todo test fails the run.
import { readFileSync } from "node:fs";

const file = process.argv[2];
if (!file) {
  console.error("usage: node scripts/check-no-skipped-tests.mjs <vitest json report>");
  process.exit(2);
}
const report = JSON.parse(readFileSync(file, "utf8"));
const skipped = [];
for (const f of report.testResults ?? []) {
  for (const a of f.assertionResults ?? []) {
    if (a.status === "skipped" || a.status === "pending" || a.status === "todo") skipped.push(a.fullName);
  }
}
const ran = report.numTotalTests ?? 0;
if (ran === 0) {
  console.error("No tests ran at all.");
  process.exit(1);
}
if (skipped.length > 0) {
  console.error(`${skipped.length} test(s) did not run (skipped or todo), so the live run is not complete:`);
  for (const n of skipped) console.error(`  - ${n}`);
  process.exit(1);
}
console.log(`All ${ran} tests ran; none skipped.`);
