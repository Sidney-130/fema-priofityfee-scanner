import { FeeSnapshot, FeeEntry } from "../types";
import { getConfig } from "../config";

interface CacheEntry {
  snapshot: FeeSnapshot;
  entries: FeeEntry[];
  expiresAt: number;
}

let _entry: CacheEntry | null = null;

export function getCached(): { snapshot: FeeSnapshot; entries: FeeEntry[] } | null {
  if (_entry && Date.now() < _entry.expiresAt) {
    return { snapshot: _entry.snapshot, entries: _entry.entries };
  }
  return null;
}

export function setCache(snapshot: FeeSnapshot, entries: FeeEntry[]): void {
  const { cacheDurationMs } = getConfig();
  _entry = {
    snapshot,
    entries,
    expiresAt: Date.now() + cacheDurationMs,
  };
}

export function clearCache(): void {
  _entry = null;
}
