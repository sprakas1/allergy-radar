#!/usr/bin/env tsx
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { envFromProcess } from "../src/api/node-handler.ts";
import { parseProfile, defaultProfile } from "../src/lib/profile.ts";
import { runDailyNotify } from "../src/lib/run-daily.ts";

async function loadProfile() {
  const path = process.argv[2] || process.env.ALLERGY_PROFILE_PATH || "allergy-profile.json";
  try {
    const raw = await readFile(resolve(path), "utf8");
    return parseProfile(JSON.parse(raw));
  } catch {
    if (process.env.ALLERGY_PROFILE_JSON) {
      return parseProfile(JSON.parse(process.env.ALLERGY_PROFILE_JSON));
    }
    return defaultProfile();
  }
}

const profile = await loadProfile();
const { digestText, results } = await runDailyNotify(envFromProcess(), profile);
console.log(digestText);
console.log("---");
console.log(JSON.stringify(results, null, 2));
if (results.every((r) => !r.ok)) process.exitCode = 1;
