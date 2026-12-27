import { afterEach, describe, expect, it, vi } from "vitest";
import { loadNamedProfile, loadProfile } from "../src/lib/browser-profile.ts";
import { defaultProfile, STORAGE_KEY } from "../src/lib/profile.ts";
import type { AllergyProfile } from "../src/lib/types.ts";

const saved: AllergyProfile = { ...defaultProfile(), allergens: [], alertThreshold: "low" };
const imported: AllergyProfile = {
  ...defaultProfile(),
  allergens: [{ id: "maple", sensitivity: "mild" }],
};

function browser(path: string, previous?: AllergyProfile) {
  const location = new URL(path, "https://example.com");
  const history = {
    state: { page: 1 },
    replaceState: vi.fn((_state, _title, url) => { location.href = String(url); }),
  };
  const storage = new Map<string, string>();
  if (previous) storage.set(STORAGE_KEY, JSON.stringify(previous));
  const localStorage = {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: vi.fn((key: string, value: string) => { storage.set(key, value); }),
  };
  vi.stubGlobal("window", { location, history, localStorage });
  const request = vi.fn().mockResolvedValue(Response.json({ profile: imported }));
  vi.stubGlobal("fetch", request);
  return { request, history, location, localStorage };
}

function openLink(signal = new AbortController().signal) {
  const { user, profile, link } = loadProfile();
  expect(link).toBeUndefined();
  expect(user).not.toBeNull();
  return loadNamedProfile(user!, profile, signal);
}

afterEach(() => vi.unstubAllGlobals());

describe("named profile links", () => {
  it("removes the handle before the request finishes, saves the returned list and reloads it", async () => {
    const { request, location, history, localStorage } = browser("/?user=%20alex%20&view=day#today", saved);
    const pending = openLink();
    expect(location.href).toBe("https://example.com/?view=day#today");
    expect(history.replaceState).toHaveBeenCalledWith(history.state, "", expect.any(URL));
    expect(request).toHaveBeenCalledWith("/api/profile?user=alex", expect.objectContaining({ cache: "no-store" }));
    expect(await pending).toEqual({ profile: imported, storageError: false });
    expect(localStorage.setItem).toHaveBeenCalledWith(STORAGE_KEY, JSON.stringify(imported));
    expect(loadProfile()).toEqual({ user: null, profile: imported, link: undefined });
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("encodes the handle and gives it precedence over other profile links", async () => {
    const { request, location } = browser("/?user=a%2Bb%26c&profile=invalid#a=birch:m");
    expect((await openLink()).profile).toEqual(imported);
    expect(request.mock.calls[0][0]).toBe("/api/profile?user=a%2Bb%26c");
    expect(location.href).toBe("https://example.com/");
    expect(loadProfile().profile).toEqual(imported);
  });

  it.each([404, 500, "offline", "bad JSON", "missing profile", "invalid profile"] as const)("retains the saved list on %s", async failure => {
    const { request, location, localStorage } = browser("/?user=unknown#a=birch:m", saved);
    if (failure === "offline") request.mockRejectedValueOnce(new Error("Offline"));
    else if (failure === "bad JSON") request.mockResolvedValueOnce(new Response("invalid"));
    else if (failure === "missing profile") request.mockResolvedValueOnce(Response.json({}));
    else if (failure === "invalid profile") request.mockResolvedValueOnce(Response.json({ profile: { ...imported, allergens: [null] } }));
    else request.mockResolvedValueOnce(Response.json({ error: "Profile not found" }, { status: failure }));
    expect(await openLink()).toEqual({ profile: saved, storageError: false });
    expect(location.href).toBe("https://example.com/");
    expect(localStorage.setItem).not.toHaveBeenCalled();
    expect(loadProfile().profile).toEqual(saved);
  });

  it("falls back to the Austin default when no saved list exists", async () => {
    const { request, localStorage } = browser("/?user=");
    request.mockResolvedValueOnce(new Response(null, { status: 404 }));
    expect((await openLink()).profile).toEqual(defaultProfile());
    expect(localStorage.setItem).not.toHaveBeenCalled();
  });

  it("can display a successful import when browser storage is unavailable", async () => {
    const { localStorage } = browser("/?user=alex");
    localStorage.setItem.mockImplementation(() => { throw new Error("Storage blocked"); });
    expect(await openLink()).toEqual({ profile: imported, storageError: true });
  });

  it("does not save a late response after cancellation", async () => {
    const { localStorage } = browser("/?user=alex", saved);
    const controller = new AbortController();
    const pending = openLink(controller.signal);
    controller.abort();
    await pending;
    expect(localStorage.setItem).not.toHaveBeenCalled();
  });

  it("still accepts a hash without making a profile request", () => {
    const { request } = browser("/#a=birch:m", saved);
    const state = loadProfile();
    expect(state.user).toBeNull();
    expect(state.profile.allergens).toEqual([{ id: "birch", sensitivity: "mild" }]);
    expect(request).not.toHaveBeenCalled();
  });
});
