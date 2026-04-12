import { FeeSnapshot } from "../types";

let _latestSnapshot: FeeSnapshot | null = null;
let _persistInterval: ReturnType<typeof setInterval> | null = null;

export function setLatestSnapshot(s: FeeSnapshot): void {
  _latestSnapshot = s;
}

export function getLatestSnapshotSync(): FeeSnapshot | null {
  return _latestSnapshot;
}

export function startPersistedInterval(
  getSnapshot: () => FeeSnapshot | null,
  intervalMs = 15_000
): void {
  if (_persistInterval) return;

  _persistInterval = setInterval(() => {
    const snapshot = getSnapshot();
    if (snapshot) setLatestSnapshot(snapshot);
  }, intervalMs);
}

export function stopPersistedInterval(): void {
  if (_persistInterval) {
    clearInterval(_persistInterval);
    _persistInterval = null;
  }
}
