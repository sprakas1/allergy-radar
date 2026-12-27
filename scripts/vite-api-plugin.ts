import type { IncomingMessage, ServerResponse } from "node:http";
import type { Plugin } from "vite";

export function allergyApiPlugin(): Plugin {
  return {
    name: "allergy-radar-api",
    configureServer(server) {
      server.middlewares.use((req: IncomingMessage, res: ServerResponse, next) => {
        if (!req.url?.startsWith("/api")) {
          next();
          return;
        }
        void import("../src/api/node-handler.ts")
          .then(({ handleNodeApi }) => handleNodeApi(req, res))
          .catch((err: unknown) => {
            res.statusCode = 500;
            res.setHeader("content-type", "application/json");
            res.end(JSON.stringify({ error: String(err) }));
          });
      });
    },
  };
}
