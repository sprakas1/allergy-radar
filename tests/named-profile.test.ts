import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { onRequest } from "../functions/api/[[path]].ts";
import { app } from "../src/api/app.ts";
import { defaultProfile, parseProfile } from "../src/lib/profile.ts";

const patch = { allergens: [{ id: "maple", sensitivity: "mild" }], alertThreshold: "high" };
const profiles = JSON.stringify({ alex: patch, other: { allergens: [] } });

async function expectMissing(query: string, secret?: string) {
  const res = await app.request("/api/profile" + query, {}, {
    NAMED_PROFILES_JSON: secret,
    ALLERGY_PROFILE_JSON: JSON.stringify(defaultProfile()),
  });
  expect(res.status).toBe(404);
  expect(res.headers.get("Cache-Control")).toBe("no-store, private");
  expect(await res.json()).toEqual({ error: "Profile not found" });
}

describe("GET /api/profile", () => {
  it("looks up only the trimmed handle and fills in defaults for omitted fields", async () => {
    const res = await app.request("/api/profile?user=%20alex%20", {}, { NAMED_PROFILES_JSON: profiles });
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store, private");
    expect(await res.json()).toEqual({ profile: { ...defaultProfile(), ...patch } });
  });

  it("preserves an explicitly empty selection and a null station", async () => {
    const entry = { allergens: [], stationId: null };
    const res = await app.request("/api/profile?user=alex", {}, { NAMED_PROFILES_JSON: JSON.stringify({ alex: entry }) });
    expect(await res.json()).toEqual({ profile: { ...defaultProfile(), ...entry } });
  });

  it("normalizes entries and returns only fields understood by the dashboard", async () => {
    const entry = { allergens: [{ id: "unknown" }, { id: "birch" }], extra: "omit this" };
    const res = await app.request("/api/profile?user=alex", {}, { NAMED_PROFILES_JSON: JSON.stringify({ alex: entry }) });
    expect(await res.json()).toEqual({ profile: { ...defaultProfile(), allergens: [{ id: "birch", sensitivity: "moderate" }] } });
  });

  it.each(["", "?user=", "?user=%20%20", "?user=missing", "?user=Alex", "?user=alex&user=other"])(
    "returns the same private 404 for a missing or invalid handle (%s)",
    query => expectMissing(query, profiles),
  );

  it.each(["__proto__", "constructor", "prototype", "toString", "hasOwnProperty"])(
    "rejects %s even as an explicitly configured key", async key => {
      await expectMissing("?user=" + key, profiles);
      await expectMissing("?user=" + key, JSON.stringify({ [key]: patch }));
    },
  );

  it.each([undefined, "", "{", "null", "1", '"text"', "[]", '{"alex":null}', '{"alex":42}',
    '{"alex":[]}', '{"alex":{"allergens":"bad"}}', '{"alex":{"location":[]}}', '{"alex":{"version":9}}',
    '{"alex":{"allergens":[null]}}', '{"alex":{"stationId":{}}}', '{"alex":{"timezone":42}}',
    '{"alex":{"alertThreshold":true}}', '{"alex":{"location":{"name":"Austin","latitude":92,"longitude":0}}}'])(
    "returns a private 404 for an unset or invalid binding (%s)",
    secret => expectMissing("?user=alex", secret),
  );

  it("does not treat an array index as a handle", () => expectMissing("?user=0", "[{}]"));

  it("passes the generic example through Pages and parseProfile without losing any fields", async () => {
    const text = readFileSync(new URL("../.env.example", import.meta.url), "utf8");
    const secret = text.match(/^NAMED_PROFILES_JSON='(.+)'$/m)![1];
    const { alex } = JSON.parse(secret);
    expect(parseProfile(alex)).toEqual(alex);
    const response = await onRequest({
      request: new Request("https://example.com/api/profile?user=alex"),
      env: { NAMED_PROFILES_JSON: secret },
    } as Parameters<typeof onRequest>[0]);
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store, private");
    expect(await response.json()).toEqual({ profile: alex });
  });
});
