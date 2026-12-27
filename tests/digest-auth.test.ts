import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { app, type ApiEnv } from "../src/api/app.ts";
import { GEORGETOWN_STATION_ID } from "../src/lib/constants.ts";
import {
  bearerTokenFromHeader,
  digestTokenAccepted,
  timingSafeEqualUtf8,
} from "../src/lib/digest-auth.ts";
import { defaultProfile } from "../src/lib/profile.ts";

const TOKEN = "test-digest-token";

const clientProfile = {
  ...defaultProfile(),
  stationId: GEORGETOWN_STATION_ID,
};

function env(overrides: Partial<ApiEnv> = {}): ApiEnv {
  return { DIGEST_API_TOKEN: TOKEN, ...overrides };
}

function graphqlResponse(data: unknown): Response {
  return new Response(JSON.stringify({ data }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

function stationPayload() {
  return {
    station: {
      id: GEORGETOWN_STATION_ID,
      name: "Allergy & Asthma Center of Georgetown",
      displayCity: "Austin Area (Georgetown)",
      city: "Georgetown",
      state: "TX",
      country: "US",
      latitude: 30.6141866,
      longitude: -97.6811797,
      isOnMap: true,
      displayType: "ALL",
      scaleSet: { scales: [] },
    },
  };
}

function collectionsPayload() {
  return {
    allergenCollectionSets: [
      {
        date: "2026-12-23",
        comment: "",
        isCommentPublic: false,
        weatherNotes: "",
        allergenCollections: [
          {
            value: 201,
            allergen: {
              name: "Cupressaceae",
              commonName: "Juniper family, Cedar",
              category: "TREE",
              type: "POLLEN",
            },
          },
        ],
      },
    ],
  };
}

function weatherPayload() {
  return {
    timezone: "America/Chicago",
    current: {
      time: "2026-12-27T08:00",
      temperature_2m: 52,
      relative_humidity_2m: 40,
      precipitation: 0,
      wind_speed_10m: 10,
      wind_gusts_10m: 22,
    },
    daily: {
      time: ["2026-12-27"],
      temperature_2m_max: [60],
      temperature_2m_min: [40],
      precipitation_sum: [0],
      wind_gusts_10m_max: [25],
      relative_humidity_2m_mean: [45],
    },
  };
}

beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(typeof input === "object" && "url" in input ? input.url : input);
      if (url.includes("pollen.aaaai.org")) {
        const raw = typeof init?.body === "string" ? init.body : "";
        const query = raw.includes("allergenCollectionSets") ? collectionsPayload() : stationPayload();
        return graphqlResponse(query);
      }
      if (url.includes("open-meteo.com")) {
        return new Response(JSON.stringify(weatherPayload()), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      return new Response("ok", { status: 200 });
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("digest token helper", () => {
  it("compares UTF-8 strings in constant time", () => {
    expect(timingSafeEqualUtf8("abc", "abc")).toBe(true);
    expect(timingSafeEqualUtf8("abc", "abd")).toBe(false);
    expect(timingSafeEqualUtf8("abc", "ab")).toBe(false);
  });

  it("parses Bearer tokens and fails closed when the secret is unset", () => {
    expect(bearerTokenFromHeader("Bearer secret")).toBe("secret");
    expect(digestTokenAccepted(undefined, "Bearer secret")).toBe(false);
    expect(digestTokenAccepted("", "Bearer secret")).toBe(false);
    expect(digestTokenAccepted("secret", "Bearer secret")).toBe(true);
    expect(digestTokenAccepted("secret", "Bearer other")).toBe(false);
  });
});

describe("GET /api/digest auth", () => {
  it("rejects when DIGEST_API_TOKEN is unset", async () => {
    const res = await app.request("/api/digest", { method: "GET" }, {});
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "Forbidden" });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("rejects a wrong Bearer token", async () => {
    const res = await app.request(
      "/api/digest",
      { method: "GET", headers: { Authorization: "Bearer wrong" } },
      env(),
    );
    expect(res.status).toBe(403);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("accepts a valid Bearer token and returns a digest", async () => {
    const res = await app.request(
      "/api/digest",
      { method: "GET", headers: { Authorization: `Bearer ${TOKEN}` } },
      env(),
    );
    expect(res.status).toBe(200);
    const json = (await res.json()) as { digest?: { text?: string } };
    expect(json.digest?.text).toContain("Allergy Radar");
    expect(json.digest?.text).toContain("Austin, Texas");
  });
});

describe("POST /api/digest auth", () => {
  it("blocks send:true without auth even when a client profile is supplied", async () => {
    const res = await app.request(
      "/api/digest",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ profile: clientProfile, send: true }),
      },
      {},
    );
    expect(res.status).toBe(403);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("blocks send:true with a wrong token", async () => {
    const res = await app.request(
      "/api/digest",
      {
        method: "POST",
        headers: { "content-type": "application/json", Authorization: "Bearer nope" },
        body: JSON.stringify({ profile: clientProfile, send: true }),
      },
      env(),
    );
    expect(res.status).toBe(403);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("allows send:true with a valid token", async () => {
    const res = await app.request(
      "/api/digest",
      {
        method: "POST",
        headers: { "content-type": "application/json", Authorization: `Bearer ${TOKEN}` },
        body: JSON.stringify({ profile: clientProfile, send: true }),
      },
      env({ NTFY_TOPIC: "test-topic" }),
    );
    expect(res.status).toBe(200);
    const json = (await res.json()) as { digest?: { text?: string }; delivery?: Array<{ channel: string }> };
    expect(json.digest?.text).toContain("Allergy Radar");
    expect(json.delivery?.some((d) => d.channel === "ntfy")).toBe(true);
  });

  it("allows an unauthenticated preview from a client-supplied profile with send:false", async () => {
    const res = await app.request(
      "/api/digest",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ profile: clientProfile, send: false }),
      },
      {},
    );
    expect(res.status).toBe(200);
    const json = (await res.json()) as { digest?: { text?: string }; delivery?: unknown[] };
    expect(json.digest?.text).toContain("Austin, Texas");
    expect(json.delivery).toEqual([]);
  });
});
