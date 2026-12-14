import { fetchLiveModels, type LiveModel, type LiveModelsResult } from "./lib/lib";
import { readCache, writeCache, isFresh } from "./cache";

export type FetchModelsFn = (
  baseUrl: string,
  apiKey: string,
  modelsUrlOverride: string,
  proxy?: string,
) => LiveModelsResult | Promise<LiveModelsResult>;

export interface GetModelIdsOptions {
  cacheDir: string;
  ttlMs?: number;
  now?: number;
  force?: boolean;
  fetchFn?: FetchModelsFn;
  // Static models: list from providers.yaml, used only when live
  // detection (fresh cache or fetch) yields no ids at all - see
  // design_pi_extension.md §4 "detect first, static list is the fallback".
  staticIds?: string[];
  /** Optional discovery allowlist for Google, applied before caching. */
  allowedIds?: string[];
}

export interface GetModelIdsResult {
  models: LiveModel[];
  source: "live" | "cache" | "stale-cache" | "static" | "none";
  warning?: string;
}

export async function getModelIds(
  instanceName: string,
  baseUrl: string,
  modelsUrlOverride: string | undefined,
  apiKey: string,
  options: GetModelIdsOptions,
  proxy?: string,
): Promise<GetModelIdsResult> {
  const ttlMs = options.ttlMs ?? 24 * 60 * 60 * 1000;
  const now = options.now ?? Date.now();
  const fetchFn = options.fetchFn ?? fetchLiveModels;
  // An injected double may only declare the original three arguments; extra
  // arguments are harmless, while the default curl implementation uses proxy.
  const fetchModels = () => fetchFn(baseUrl, apiKey, modelsUrlOverride ?? "", proxy);
  const force = options.force ?? false;

  const cached = readCache(options.cacheDir, instanceName);
  const allowed = options.allowedIds === undefined ? undefined : new Set(options.allowedIds);
  const filterAllowed = (models: LiveModel[]) => allowed === undefined ? models : models.filter((model) => allowed.has(model.id));
  if (!force && cached && isFresh(cached, ttlMs, now)) {
    const models = filterAllowed(cached.models);
    return { models, source: models.length > 0 ? "cache" : "static" };
  }

  const result = await fetchModels();
  if (result.ok) {
    const models = filterAllowed(result.models);
    writeCache(options.cacheDir, instanceName, models);
    return { models, source: "live" };
  }

  if (cached) {
    return {
      models: cached.models,
      source: "stale-cache",
      warning: `${instanceName}: live fetch failed (${result.error}), using stale cache from ${new Date(cached.fetchedAt).toISOString()}`,
    };
  }

  const staticIds = options.staticIds ?? [];
  if (staticIds.length > 0) {
    return {
      models: staticIds.map((id) => ({ id })),
      source: "static",
      warning: `${instanceName}: live fetch failed (${result.error}), using static models: list from providers.yaml`,
    };
  }

  return {
    models: [],
    source: "none",
    warning: `${instanceName}: live fetch failed (${result.error}), no cache and no static models: list available`,
  };
}
