/**
 * Copy learner core: picks which sales-page copy version a visitor sees and learns
 * which version sells. Pure functions over the shared `Sql` surface so tests can run
 * them on an in-memory PGLite database.
 *
 * Rule (UAAE-shaped): try every version once, then explore a random version
 * COPY_EPSILON of the time and otherwise show the version with the best sell rate.
 * Sell rate = sales / decided views (sample average). A fixed step size is NOT used:
 * sales are rare events, and a fixed-step estimate would chase whichever version
 * sold most recently.
 */
import type { Sql } from "./db";
import {
  COPY_EPSILON,
  COPY_VARIANTS,
  COPY_WINDOW_HOURS,
  type CopyVariant,
} from "./copy-variants.ts";

export const CONTROL = "control";

type Variants = Record<string, CopyVariant[]>;
type Rng = () => number;

export type ArmStats = {
  arm: string;
  shown: number;
  decided: number;
  sold: number;
  open: number;
  rate: number | null;
};

export function armsFor(kitId: string, variants: Variants = COPY_VARIANTS): string[] {
  const list = variants[kitId] ?? [];
  return list.length ? [CONTROL, ...list.map((v) => v.id)] : [];
}

/** The copy for a non-control version, or null for control (use the listing's own copy). */
export function copyFor(
  kitId: string,
  arm: string,
  variants: Variants = COPY_VARIANTS,
): { headline: string; subhead: string } | null {
  const v = (variants[kitId] ?? []).find((x) => x.id === arm);
  return v ? { headline: v.headline, subhead: v.subhead } : null;
}

/** Close views older than the window with no sale as "did not buy". Returns how many closed. */
export async function closeExpired(sql: Sql, hours = COPY_WINDOW_HOURS): Promise<number> {
  const rows = await sql<{ id: string }>`
    update copy_trials
    set outcome = 0, decided_at = now()
    where outcome is null and shown_at < now() - (${hours}::int * interval '1 hour')
    returning id
  `;
  return rows.length;
}

export async function armStats(sql: Sql, kitId: string): Promise<Record<string, ArmStats>> {
  const rows = await sql<{ arm: string; shown: unknown; decided: unknown; sold: unknown; open: unknown }>`
    select arm,
           count(*) as shown,
           count(outcome) as decided,
           coalesce(sum(outcome), 0) as sold,
           count(*) filter (where outcome is null) as open
    from copy_trials
    where kit_id = ${kitId}
    group by arm
  `;
  const out: Record<string, ArmStats> = {};
  for (const r of rows) {
    const decided = Number(r.decided);
    const sold = Number(r.sold);
    out[r.arm] = {
      arm: r.arm,
      shown: Number(r.shown),
      decided,
      sold,
      open: Number(r.open),
      rate: decided > 0 ? sold / decided : null,
    };
  }
  return out;
}

export type Pick = { trialId: string; arm: string; reason: string };

export async function chooseCopy(
  sql: Sql,
  kitId: string,
  prevTrialId: string | null,
  opts: { rng?: Rng; variants?: Variants; epsilon?: number; newId?: () => string } = {},
): Promise<Pick | null> {
  const rng = opts.rng ?? Math.random;
  const arms = armsFor(kitId, opts.variants);
  if (arms.length < 2) return null;
  await closeExpired(sql);

  // Same visitor within the window keeps the same version (refreshes don't count twice).
  if (prevTrialId) {
    const rows = await sql<{ arm: string }>`
      select arm from copy_trials
      where id = ${prevTrialId} and kit_id = ${kitId} and outcome is null
    `;
    if (rows[0] && arms.includes(rows[0].arm)) {
      return { trialId: prevTrialId, arm: rows[0].arm, reason: "same visitor" };
    }
  }

  const stats = await armStats(sql, kitId);
  const pickRandom = (list: string[]) => list[Math.min(list.length - 1, Math.floor(rng() * list.length))];
  const untried = arms.filter((a) => !stats[a]);
  let arm: string;
  let reason: string;
  if (untried.length) {
    arm = pickRandom(untried);
    reason = "initial exploration";
  } else if (rng() < (opts.epsilon ?? COPY_EPSILON)) {
    arm = pickRandom(arms);
    reason = "exploration";
  } else {
    const rateOf = (a: string) => stats[a]?.rate ?? 0;
    const best = Math.max(...arms.map(rateOf));
    arm = pickRandom(arms.filter((a) => rateOf(a) === best));
    reason = "exploit";
  }

  const trialId = (opts.newId ?? (() => crypto.randomUUID()))();
  await sql`insert into copy_trials (id, kit_id, arm) values (${trialId}, ${kitId}, ${arm})`;
  return { trialId, arm, reason };
}

/**
 * Credit a paid sale to the version its buyer saw. Matches only a trial for the same kit,
 * and only once per trial (webhook and paid page may both report the same sale).
 * A sale after the window still counts: the buyer did buy.
 */
export async function recordSale(
  sql: Sql,
  trialId: string,
  kitId: string,
  saleId: string,
): Promise<boolean> {
  const rows = await sql<{ id: string }>`
    update copy_trials
    set outcome = 1, decided_at = now(), sale_id = ${saleId}
    where id = ${trialId} and kit_id = ${kitId} and sale_id is null
    returning id
  `;
  return rows.length > 0;
}

/** Aggregate counts per kit and version. No trial ids, no sale ids. */
export async function report(sql: Sql): Promise<Array<{ kitId: string } & ArmStats>> {
  const kits = await sql<{ kit_id: string }>`select distinct kit_id from copy_trials order by kit_id`;
  const out: Array<{ kitId: string } & ArmStats> = [];
  for (const { kit_id } of kits) {
    const stats = await armStats(sql, kit_id);
    for (const s of Object.values(stats).sort((a, b) => a.arm.localeCompare(b.arm))) {
      out.push({ kitId: kit_id, ...s });
    }
  }
  return out;
}
