// provider-types-location.ts: where the provider type file comes from.
//
// Types are shared reference data, kept out of this package so other tools can
// use the same definitions. Lookup order:
//
//   1. AGENT_PROVIDER_TYPES              explicit file, any location
//   2. <cache>/ai-info/provider-types.toml   downloaded & cached (24h TTL)
//   3. package-local types.toml          offline fallback shipped here
//
// The fallback matters: an offline machine must not make Pi unable to start.
import { existsSync, mkdirSync, statSync, writeFileSync } from "fs";
import os from "os";
import path from "path";
import { curlGet } from "./lib/lib";
import { providerConfigDir } from "./provider-config-location";

export const DEFAULT_PROVIDER_TYPES_URL =
  "https://raw.giteeusercontent.com/lrobot/ai-info/raw/main/provider-types.toml";
const PROVIDER_TYPES_TTL_MS = 24 * 60 * 60 * 1000;

export function aiInfoCacheDir(): string {
  const cacheRoot = process.env.XDG_CACHE_HOME || path.join(os.homedir(), ".cache");
  return path.join(cacheRoot, "ai-info");
}

export function providerTypesCandidates(): string[] {
  return [
    path.join(aiInfoCacheDir(), "provider-types.toml"),
    path.join(providerConfigDir(), "types.toml"),
  ];
}

/** Resolve the type file, or null when none exists. */
export function resolveProviderTypesPath(): string | null {
  const explicit = process.env.AGENT_PROVIDER_TYPES;
  if (explicit) {
    if (!existsSync(explicit)) {
      throw new Error(`AGENT_PROVIDER_TYPES points at a missing file: ${explicit}`);
    }
    return explicit;
  }
  for (const candidate of providerTypesCandidates()) {
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

/**
 * Ensure <cache>/ai-info/provider-types.toml is present and fresh (< 24h),
 * downloading from DEFAULT_PROVIDER_TYPES_URL when absent or stale. Falls back
 * to stale cache or package-local types.toml on network errors.
 */
export function ensureProviderTypesPath(): string | null {
  const explicit = process.env.AGENT_PROVIDER_TYPES;
  if (explicit) {
    if (!existsSync(explicit)) {
      throw new Error(`AGENT_PROVIDER_TYPES points at a missing file: ${explicit}`);
    }
    return explicit;
  }

  const cachePath = path.join(aiInfoCacheDir(), "provider-types.toml");
  let hasStale = false;
  if (existsSync(cachePath)) {
    try {
      const mtimeMs = statSync(cachePath).mtimeMs;
      if (Date.now() - mtimeMs < PROVIDER_TYPES_TTL_MS) {
        return cachePath;
      }
      hasStale = true;
    } catch {
      hasStale = true;
    }
  }

  const url = process.env.AGENT_PROVIDER_TYPES_URL?.trim() || DEFAULT_PROVIDER_TYPES_URL;
  const { status, body } = curlGet(url, [], 15);
  if (status === "200" && body.trim().length > 0) {
    try {
      mkdirSync(path.dirname(cachePath), { recursive: true });
      writeFileSync(cachePath, body, "utf8");
      return cachePath;
    } catch {
      // Fall through to stale/bundled fallback if cache dir is not writable.
    }
  }

  if (hasStale) return cachePath;
  const fallback = path.join(providerConfigDir(), "types.toml");
  return existsSync(fallback) ? fallback : null;
}
