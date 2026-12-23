// The publisher quiz button (NP plan 1.8; Camila's tap 2026-12-16 14:45 CT, "Option A": cream + gold double ring).
// Lane SEO's snippet hotlinks https://edeninstitute.health/wired-quiz-button.png and shows it at 300 x 100, so the
// file must stay at this path, a real PNG, 600 x 200 (2x), and small.
import { readFileSync, statSync } from "node:fs";
import { describe, expect, it } from "vitest";

const FILE = "public/wired-quiz-button.png";

describe("publisher quiz button picture", () => {
  it("is a 600 x 200 PNG under 100 KB at the path the snippet uses", () => {
    const b = readFileSync(FILE);
    expect([...b.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect(b.subarray(12, 16).toString("ascii")).toBe("IHDR");
    expect([b.readUInt32BE(16), b.readUInt32BE(20)]).toEqual([600, 200]);
    expect(statSync(FILE).size).toBeLessThan(100_000);
  });
});
