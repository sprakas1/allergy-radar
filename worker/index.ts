/// <reference types="@cloudflare/workers-types" />
import { app, type ApiEnv } from "../src/api/app.ts";
import { runDailyNotify } from "../src/lib/run-daily.ts";

/**
 * HTTP `/api/digest` that reads ALLERGY_PROFILE_JSON or sends notifications
 * requires Authorization: Bearer <DIGEST_API_TOKEN>. The scheduled cron trigger
 * runs inside this isolate — it never hits public HTTP and does not need that token.
 */
export default {
  fetch: app.fetch,
  async scheduled(_event: ScheduledEvent, env: ApiEnv, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(
      runDailyNotify(env)
        .then((result) => {
          console.log(
            JSON.stringify({
              msg: "allergy-radar digest sent",
              results: result.results,
            }),
          );
        })
        .catch((err: unknown) => {
          console.error("allergy-radar cron failed", err);
        }),
    );
  },
};
