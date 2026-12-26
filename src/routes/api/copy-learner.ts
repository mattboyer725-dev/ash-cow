import { createFileRoute } from "@tanstack/react-router";
import { timingSafeEqual } from "node:crypto";

/**
 * Copy learner results (aggregate counts only). Requires OPERATOR_SECRET to be set and
 * sent as the x-operator-key header; otherwise it answers 404 as if it did not exist.
 */
export const Route = createFileRoute("/api/copy-learner")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const secret = process.env.OPERATOR_SECRET?.trim() ?? "";
        const key = request.headers.get("x-operator-key") ?? "";
        const allowed =
          secret.length > 0 &&
          key.length === secret.length &&
          timingSafeEqual(Buffer.from(key), Buffer.from(secret));
        if (!allowed) return Response.json({ error: "Not found." }, { status: 404 });

        const { getSql } = await import("@/lib/db");
        const core = await import("@/lib/copy-learner.core");
        const { COPY_EPSILON, COPY_WINDOW_HOURS } = await import("@/lib/copy-variants");
        const { copyLearnerOn } = await import("@/lib/copy-learner");
        const sql = await getSql();
        await core.closeExpired(sql);
        return Response.json({
          enabled: copyLearnerOn(),
          epsilon: COPY_EPSILON,
          windowHours: COPY_WINDOW_HOURS,
          versions: await core.report(sql),
        });
      },
    },
  },
});
