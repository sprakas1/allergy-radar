/// <reference types="@cloudflare/workers-types" />
import { app, type ApiEnv } from "../src/api/app.ts";
import { runDailyNotify } from "../src/lib/run-daily.ts";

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
