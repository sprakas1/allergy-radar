import { apiProfile } from "./client-api.ts";
import { STORAGE_KEY, defaultProfile, mergeProfile, parseProfile, profileFromHash } from "./profile.ts";
import type { AllergyProfile } from "./types.ts";

function savedProfile(): AllergyProfile {
  if (typeof window === "undefined") return defaultProfile();
  let base = defaultProfile();
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored) base = parseProfile(JSON.parse(stored));
  } catch {
    // Private browsing may block storage. The list can still be edited in memory.
  }
  return base;
}

function readLink() {
  if (typeof window === "undefined") return undefined;
  const { hash, search } = window.location;
  const params = new URLSearchParams(hash.slice(1));
  if (params.has("profile") || params.has("a")) return profileFromHash(hash);
  if (new URLSearchParams(search).has("profile")) return profileFromHash(search);
  return undefined;
}

export function loadProfile(base = savedProfile()) {
  const user = typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("user");
  const link = user === null ? readLink() : undefined;
  return { profile: link ? mergeProfile(base, link) : base, link, user };
}

export function storeProfile(profile: AllergyProfile): boolean {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
    return true;
  } catch {
    return false;
  }
}

export async function loadNamedProfile(user: string, fallback: AllergyProfile, signal: AbortSignal) {
  // Remove the handle immediately, including on timeout or a failed lookup.
  // A competing import must not overwrite the named profile on reload.
  const url = new URL(window.location.href);
  url.searchParams.delete("user");
  url.searchParams.delete("profile");
  const hash = new URLSearchParams(url.hash.slice(1));
  if (hash.has("profile") || hash.has("a")) url.hash = "";
  window.history.replaceState(window.history.state, "", url);

  const profile = await apiProfile(user.trim(), signal);
  if (!profile || signal.aborted) return { profile: fallback, storageError: false };
  return { profile, storageError: !storeProfile(profile) };
}
