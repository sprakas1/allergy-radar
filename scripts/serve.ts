#!/usr/bin/env tsx
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { handleNodeApi } from "../src/api/node-handler.ts";

const dist = join(process.cwd(), "dist");
const port = Number(process.env.PORT || 4321);

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

const server = createServer((req, res) => {
  if (req.url?.startsWith("/api")) {
    void handleNodeApi(req, res);
    return;
  }
  void (async () => {
    const raw = decodeURIComponent((req.url ?? "/").split("?")[0] || "/");
    const rel = raw === "/" ? "/index.html" : raw;
    const file = join(dist, normalize(rel).replace(/^(\.\.[/\\])+/, ""));
    if (!file.startsWith(dist)) {
      res.statusCode = 403;
      res.end("Forbidden");
      return;
    }
    try {
      const buf = await readFile(file);
      res.setHeader("content-type", TYPES[extname(file)] ?? "application/octet-stream");
      res.end(buf);
    } catch {
      try {
        const index = await readFile(join(dist, "index.html"));
        res.setHeader("content-type", "text/html; charset=utf-8");
        res.end(index);
      } catch {
        res.statusCode = 404;
        res.end("Not found. Run npm run build first.");
      }
    }
  })();
});

server.listen(port, () => {
  console.log(`Allergy Radar on http://localhost:${port}`);
});
