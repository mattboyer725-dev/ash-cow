import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import type { Sql } from "./db";
import { armStats, armsFor, chooseCopy, closeExpired, copyFor, recordSale, report } from "./copy-learner.core.ts";

const KIT = "ready-teen-build-kit-open";
const VARIANTS = {
  [KIT]: [
    { id: "short", headline: "Short headline", subhead: "Short subhead" },
    { id: "safety", headline: "Safety headline", subhead: "Safety subhead" },
  ],
};

/** The shared `Sql` surface over an in-memory PGLite with the real migration applied. */
async function freshDb(): Promise<Sql> {
  const pg = new PGlite();
  await pg.exec(readFileSync(new URL("../../migrations/0004_copy_learner.sql", import.meta.url), "utf8"));
  const run = async <T>(text: string, params: unknown[]) => (await pg.query<T>(text, params)).rows;
  const sql = (async (strings: TemplateStringsArray, ...values: unknown[]) => {
    let text = strings[0];
    for (let i = 0; i < values.length; i += 1) text += `$${i + 1}${strings[i + 1]}`;
    return run(text, values);
  }) as Sql;
  sql.query = (text, params = []) => run(text, params);
  return sql;
}

let n = 0;
const ids = () => `00000000-0000-4000-8000-${String((n += 1)).padStart(12, "0")}`;
const seq = (...values: number[]) => () => values.shift() ?? 0.99;

describe("copy learner", () => {
  it("does nothing for a kit with no approved versions", async () => {
    const sql = await freshDb();
    assert.deepEqual(armsFor(KIT, {}), []);
    assert.equal(await chooseCopy(sql, KIT, null, { variants: {} }), null);
    assert.equal((await report(sql)).length, 0);
  });

  it("tries every version before exploiting", async () => {
    const sql = await freshDb();
    const seen = new Set<string>();
    for (let i = 0; i < 3; i += 1) {
      const p = await chooseCopy(sql, KIT, null, { variants: VARIANTS, newId: ids });
      assert.equal(p?.reason, "initial exploration");
      seen.add(p!.arm);
    }
    assert.deepEqual([...seen].sort(), ["control", "safety", "short"]);
  });

  it("keeps the same version for the same visitor and does not double-count", async () => {
    const sql = await freshDb();
    const first = await chooseCopy(sql, KIT, null, { variants: VARIANTS, newId: ids });
    const again = await chooseCopy(sql, KIT, first!.trialId, { variants: VARIANTS, newId: ids });
    assert.equal(again?.trialId, first!.trialId);
    assert.equal(again?.arm, first!.arm);
    assert.equal(again?.reason, "same visitor");
    const stats = await armStats(sql, KIT);
    assert.equal(Object.values(stats).reduce((s, a) => s + a.shown, 0), 1);
  });

  it("credits a sale once, and only to a trial for the same kit", async () => {
    const sql = await freshDb();
    const p = await chooseCopy(sql, KIT, null, { variants: VARIANTS, newId: ids });
    assert.equal(await recordSale(sql, p!.trialId, "ready-safe-build-kit", "cs_wrong_kit"), false);
    assert.equal(await recordSale(sql, p!.trialId, KIT, "cs_1"), true);
    assert.equal(await recordSale(sql, p!.trialId, KIT, "cs_1"), false, "webhook + paid page report once");
    const s = (await armStats(sql, KIT))[p!.arm];
    assert.deepEqual([s.shown, s.decided, s.sold, s.open, s.rate], [1, 1, 1, 0, 1]);
  });

  it("closes views with no sale after the window as 'did not buy'", async () => {
    const sql = await freshDb();
    const p = await chooseCopy(sql, KIT, null, { variants: VARIANTS, newId: ids });
    assert.equal(await closeExpired(sql), 0, "fresh view stays open");
    await sql`update copy_trials set shown_at = now() - interval '25 hours' where id = ${p!.trialId}`;
    assert.equal(await closeExpired(sql), 1);
    const s = (await armStats(sql, KIT))[p!.arm];
    assert.deepEqual([s.decided, s.sold, s.open, s.rate], [1, 0, 0, 0]);
    // an expired visitor gets a fresh trial, not the closed one
    const later = await chooseCopy(sql, KIT, p!.trialId, { variants: VARIANTS, newId: ids });
    assert.notEqual(later?.trialId, p!.trialId);
  });

  it("a sale after the window still counts as a sale", async () => {
    const sql = await freshDb();
    const p = await chooseCopy(sql, KIT, null, { variants: VARIANTS, newId: ids });
    await sql`update copy_trials set shown_at = now() - interval '30 hours' where id = ${p!.trialId}`;
    await closeExpired(sql);
    assert.equal(await recordSale(sql, p!.trialId, KIT, "cs_late"), true);
    assert.equal((await armStats(sql, KIT))[p!.arm].sold, 1);
  });

  it("exploits the best sell rate and explores at epsilon", async () => {
    const sql = await freshDb();
    // history: short sold 2/4, control 1/4, safety 0/4
    const plan: Array<[string, number]> = [["short", 2], ["control", 1], ["safety", 0]];
    for (const [arm, sold] of plan) {
      for (let i = 0; i < 4; i += 1) {
        const id = ids();
        await sql`insert into copy_trials (id, kit_id, arm, outcome, decided_at) values (${id}, ${KIT}, ${arm}, ${i < sold ? 1 : 0}, now())`;
      }
    }
    const exploit = await chooseCopy(sql, KIT, null, { variants: VARIANTS, newId: ids, rng: seq(0.99) });
    assert.deepEqual([exploit?.arm, exploit?.reason], ["short", "exploit"]);
    const explore = await chooseCopy(sql, KIT, null, { variants: VARIANTS, newId: ids, rng: seq(0.01, 0.99) });
    assert.equal(explore?.reason, "exploration");
  });

  it("report holds aggregate counts only", async () => {
    const sql = await freshDb();
    const p = await chooseCopy(sql, KIT, null, { variants: VARIANTS, newId: ids });
    await recordSale(sql, p!.trialId, KIT, "cs_secret");
    const rows = await report(sql);
    assert.equal(rows.length, 1);
    assert.deepEqual(Object.keys(rows[0]).sort(), ["arm", "decided", "kitId", "open", "rate", "shown", "sold"]);
    assert.ok(!JSON.stringify(rows).includes(p!.trialId) && !JSON.stringify(rows).includes("cs_secret"));
  });

  it("control uses the listing's own copy; versions use theirs", () => {
    assert.equal(copyFor(KIT, "control", VARIANTS), null);
    assert.deepEqual(copyFor(KIT, "short", VARIANTS), { headline: "Short headline", subhead: "Short subhead" });
  });

  it("every configured version is well-formed and names a real kit", async () => {
    const { COPY_VARIANTS } = await import("./copy-variants.ts");
    // ready-cows.ts can't be imported under plain node (extensionless imports), so read its source.
    const listings = readFileSync(new URL("./ready-cows.ts", import.meta.url), "utf8");
    for (const [kitId, list] of Object.entries(COPY_VARIANTS)) {
      assert.ok(listings.includes(`id: "${kitId}"`), `unknown kit ${kitId}`);
      const ids = list.map((v) => v.id);
      assert.equal(new Set(ids).size, ids.length, `duplicate version id in ${kitId}`);
      for (const v of list) {
        assert.notEqual(v.id, "control");
        assert.ok(v.headline.trim().length > 10 && v.subhead.trim().length > 10, `${kitId}/${v.id} is empty`);
        assert.ok(v.headline.length <= 120, `${kitId}/${v.id} headline too long for the page`);
      }
    }
  });
});
