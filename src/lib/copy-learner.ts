import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

const chooseInput = z.object({
  kitId: z.string().min(1).max(80),
  trialId: z.string().uuid().optional(),
});

export function copyLearnerOn() {
  return typeof process !== "undefined" && process.env.COPY_LEARNER?.trim() === "on";
}

/** Which copy version this visitor sees. Never throws: on any problem the page shows its own copy. */
export const chooseCopy = createServerFn({ method: "POST" })
  .validator((raw: z.input<typeof chooseInput>) => chooseInput.parse(raw))
  .handler(async ({ data }) => {
    if (!copyLearnerOn()) return { ok: false as const };
    try {
      const { getSql } = await import("./db");
      const core = await import("./copy-learner.core");
      const sql = await getSql();
      const pick = await core.chooseCopy(sql, data.kitId, data.trialId ?? null);
      if (!pick) return { ok: false as const };
      return {
        ok: true as const,
        trialId: pick.trialId,
        arm: pick.arm,
        copy: core.copyFor(data.kitId, pick.arm),
      };
    } catch {
      return { ok: false as const };
    }
  });

/** Credit a paid sale to its copy version. Never throws: fulfilment must not depend on it. */
export async function creditSale(
  metadata: Record<string, unknown> | null | undefined,
  kitId: string,
  saleId: string,
): Promise<void> {
  const trialId = typeof metadata?.trialId === "string" ? metadata.trialId : "";
  if (!trialId || !kitId || !saleId) return;
  try {
    const { getSql } = await import("./db");
    const { recordSale } = await import("./copy-learner.core");
    await recordSale(await getSql(), trialId, kitId, saleId);
  } catch {
    // ignore: a missed credit only costs the learner one data point
  }
}
