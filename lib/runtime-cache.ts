import { getCache as getVercelCache } from "@vercel/functions";

/**
 * One runtime cache for the whole app.
 *
 * On Vercel this is Vercel's Runtime Cache. Running locally, @vercel/functions
 * falls back to an in-memory cache held in a module variable, and Next.js
 * bundles each route separately, so every route got its own private copy: a
 * value written by one route (START 24/7, an Observer heartbeat) was invisible
 * to another (status, workflow steps). Locally we keep a single store on
 * globalThis instead, shared by every route in the server process.
 */

type RuntimeCache = ReturnType<typeof getVercelCache>;
type Entry = { value: string; storedAt: number; ttl?: number; tags: Set<string> };

const globalStore = globalThis as typeof globalThis & { __jarvisRuntimeCache?: Map<string, Entry> };
const entries = globalStore.__jarvisRuntimeCache ?? new Map<string, Entry>();
globalStore.__jarvisRuntimeCache = entries;

const sharedLocalCache = {
  async get(key: string) {
    const entry = entries.get(key);
    if (!entry) return null;
    if (entry.ttl && entry.storedAt + entry.ttl * 1000 < Date.now()) {
      entries.delete(key);
      return null;
    }
    return JSON.parse(entry.value);
  },
  async set(key: string, value: unknown, options?: { ttl?: number; tags?: string[]; name?: string }) {
    entries.set(key, {
      value: JSON.stringify(value ?? null),
      storedAt: Date.now(),
      ttl: options?.ttl,
      tags: new Set(options?.tags ?? []),
    });
  },
  async delete(key: string) {
    entries.delete(key);
  },
  async expireTag(tag: string | string[]) {
    const tags = Array.isArray(tag) ? tag : [tag];
    for (const [key, entry] of entries) {
      if (tags.some((t) => entry.tags.has(t))) entries.delete(key);
    }
  },
} as unknown as RuntimeCache;

export function runtimeCacheIsLocal(): boolean {
  return !process.env.RUNTIME_CACHE_ENDPOINT || !process.env.RUNTIME_CACHE_HEADERS;
}

export function getCache(): RuntimeCache {
  return runtimeCacheIsLocal() ? sharedLocalCache : getVercelCache();
}
