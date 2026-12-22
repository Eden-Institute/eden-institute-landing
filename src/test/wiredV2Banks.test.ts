/**
 * Wired quiz v2 (2026-12-09): the v2 bank seed migration carries every *-v2 JSON exactly and INACTIVE, the generator
 * is the source, and no migration may activate a bank that still lists copy pending on Camila's review page.
 */
import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(__dirname, "..", "..");
const banksDir = join(root, "supabase", "functions", "_shared", "wired-banks");
const migDir = join(root, "supabase", "migrations");
const read = (p: string) => readFileSync(p, "utf8").replace(/\r\n/g, "\n");
const v2Files = readdirSync(banksDir).filter((f) => f.endsWith("-v2.json")).sort();
const banks = v2Files.map((f) => JSON.parse(read(join(banksDir, f))));

describe("wired v2 banks", () => {
  it("one v2 bank per set", () => {
    expect(v2Files).toEqual(["adult-v2.json", "g35-v2.json", "g68-v2.json", "g912-v2.json", "k2-v2.json", "teen-v2.json"]);
  });

  it("the seed migration holds every v2 JSON exactly, INACTIVE, idempotent", () => {
    const seeds = readdirSync(migDir).filter((f) => /_wired_v2_seed_banks\.sql$/.test(f));
    expect(seeds).toHaveLength(1);
    const sql = read(join(migDir, seeds[0]));
    const blocks = [...sql.matchAll(/values \('([a-z0-9-]+)', '([a-z0-9_]+)', \$bank\$([\s\S]*?)\$bank\$::jsonb, (true|false), '[^']+'\)\non conflict \(version\) do nothing;/g)];
    expect(blocks).toHaveLength(6);
    for (const b of banks) {
      const got = blocks.find((x) => x[1] === b.version);
      expect(got, b.version).toBeTruthy();
      expect(got![2]).toBe(b.set_kind);
      expect(got![4]).toBe("false");
      // The seed already ran with the old prompt; the 2026-12-22 migration below adds the "?".
      const seeded = b.tiebreak ? { ...b, tiebreak: { ...b.tiebreak, prompt: "Would {name} rather..." } } : b;
      expect(JSON.parse(got![3])).toEqual(seeded);
    }
  });

  it("the prompt migration brings the stored child banks to the JSON's wording, and touches nothing else", () => {
    const files = readdirSync(migDir).filter((f) => /_wired_v2_prompt_question_mark\.sql$/.test(f));
    expect(files).toHaveLength(1);
    const sql = read(join(migDir, files[0])).split("\n").filter((l) => !l.startsWith("--")).join("\n");
    const withPrompt = banks.filter((b) => b.tiebreak);
    expect(withPrompt.map((b) => b.version)).toEqual(["g35-v2", "g68-v2", "g912-v2", "k2-v2"]);
    for (const b of withPrompt) {
      expect(b.tiebreak.prompt).toBe("Would {name} rather...?");
      expect(sql).toContain(`'${b.version}'`);
    }
    expect(sql).toContain("jsonb_set(bank, '{tiebreak,prompt}', to_jsonb('Would {name} rather...?'::text), false)");
    expect(sql.match(/update /g)).toHaveLength(1);
    expect(sql).not.toMatch(/active\s*=/);
  });

  it("no migration activates a v2 bank that still has copy pending on her review page", () => {
    const pending = new Set(banks.filter((b) => (b.pending ?? []).length).map((b) => b.version));
    for (const f of readdirSync(migDir).filter((x) => x.endsWith(".sql"))) {
      const sql = read(join(migDir, f)).toLowerCase();
      if (!/update\s+public\.wired_question_banks[\s\S]*active\s*=\s*true/.test(sql)) continue;
      for (const v of pending) expect(sql.includes(`'${v}'`), `${f} activates ${v} while copy is pending`).toBe(false);
    }
  });

  it("nothing pending: page 2 (12/9 19:12) and her go tap (the screen words) approved everything", () => {
    for (const b of banks) expect(b.pending).toEqual([]);
  });

  it("the activation migration flips every set from v1 to v2 in one go, and only banks with nothing pending", () => {
    const act = readdirSync(migDir).filter((f) => /_wired_v2_activate\.sql$/.test(f));
    expect(act).toHaveLength(1);
    const sql = read(join(migDir, act[0])).split(String.fromCharCode(10)).filter((l) => !l.trim().startsWith("--")).join(" ");
    for (const b of banks) {
      expect(b.pending).toEqual([]);
      expect(sql).toContain(`'${b.version}'`);
      expect(sql).toContain(`'${b.version.replace("-v2", "-v1")}'`);
    }
    expect(sql).not.toContain("g35-kid-v1");
  });
});
