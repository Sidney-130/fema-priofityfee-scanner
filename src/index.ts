import { FemaConfig, EstimateFeeOptions, EstimateFeeResult, FeeDistribution, FeeEntry } from "./types";
import { init as applyConfig } from "./config";
import { getCached, setCache } from "./services/cache";
import {
  fetchRecentPriorityFees,
  estimateComputeUnits,
  extractProgramIds,
  resetConnection,
} from "./services/solana";
import { getProtocolProgramIds, detectProtocol, PROTOCOLS } from "./protocols";
import {
  setLatestSnapshot,
  startPersistedInterval,
  getLatestSnapshotSync,
} from "./services/database";
import { calculateFee, filterByPrograms, percentile } from "./engine/feeCalculator";

export type {
  EstimateFeeOptions,
  EstimateFeeResult,
  FemaConfig,
  FeeSnapshot,
  FeeStats,
  FeeEntry,
  Speed,
  Strategy,
  CongestionLevel,
  SolanaCluster,
} from "./types";
export type { Protocol } from "./protocols";
export { PROTOCOLS } from "./protocols";

// ─── safeSend ─────────────────────────────────────────────────────────────────

export { safeSend } from "./safeSend";
export type {
  SafeSendOptions,
  SafeSendResult,
  SafeSendNetwork,
  SafeSendMode,
  SafeSendError,
  WalletAdapter,
  AIExplanation,
} from "./safeSend/types";

// ─── SDK initialisation ───────────────────────────────────────────────────────

let _started = false;

// Deduplicate concurrent fetches — if a block scan is already in flight,
// all callers share the same promise instead of each firing their own RPC requests.
let _pendingFetch: Promise<FeeEntry[]> | null = null;

async function fetchEntries(needsProgramData: boolean): Promise<FeeEntry[]> {
  if (_pendingFetch) return _pendingFetch;
  _pendingFetch = fetchRecentPriorityFees(30, needsProgramData).finally(() => {
    _pendingFetch = null;
  });
  return _pendingFetch;
}

export function init(config: Partial<FemaConfig>): void {
  applyConfig(config);
  resetConnection();

  if (!_started) {
    // Pre-warm the cache so the first estimateFee call is instant
    fetchEntries(true).then((entries) => {
      if (entries.length > 0) {
        const { snapshot } = calculateFee(entries.map(e => e.fee).sort((a, b) => a - b), "medium", "balanced");
        setCache(snapshot, entries);
        setLatestSnapshot(snapshot);
      }
    }).catch(() => { /* silent — cache will be populated on first call */ });

    startPersistedInterval(() => getLatestSnapshotSync(), 30_000);
    _started = true;
  }
}

// ─── Primary API ──────────────────────────────────────────────────────────────

export async function estimateFee(
  options: EstimateFeeOptions = {}
): Promise<EstimateFeeResult> {
  const {
    speed = "medium",
    strategy = "balanced",
    includeStats = false,
    maxFee,
    transaction,
    protocol,
  } = options;

  // 1. Resolve program IDs from protocol shorthand or raw transaction
  let programIds: string[] = [];
  if (protocol) {
    programIds = getProtocolProgramIds(protocol);
  } else if (transaction) {
    const txPrograms = extractProgramIds(transaction);
    programIds = txPrograms;
    // Auto-detect protocol from the transaction's programs (for logging)
    const detected = detectProtocol(txPrograms);
    if (detected) {
      // Expand to full protocol program list for better coverage
      programIds = getProtocolProgramIds(detected);
    }
  }

  const needsProgramData = programIds.length > 0;
  const computeUnits = transaction ? estimateComputeUnits(transaction) : undefined;

  // 2. Try in-memory cache first (only reuse if it has program data when needed)
  const cached = getCached();
  const cacheHasProgramData = cached?.entries.some((e) => e.programs.length > 0) ?? false;

  if (cached && (!needsProgramData || cacheHasProgramData)) {
    const { fees, programFiltered } = filterByPrograms(cached.entries, programIds);
    const { fee, percentileUsed, snapshot, rawFees } = calculateFee(fees, speed, strategy, maxFee, computeUnits);
    return buildResult(fee, snapshot, percentileUsed, rawFees, includeStats, programFiltered);
  }

  // 3. Fetch fresh data from Solana RPC
  let entries: FeeEntry[] = [];
  let fromFallback = false;

  try {
    entries = await fetchEntries(needsProgramData);
    if (entries.length === 0) throw new Error("No fee data returned from RPC");
  } catch (err) {
    console.warn("[FEMA] RPC fetch failed, using fallback:", (err as Error).message);
    fromFallback = true;
  }

  // 4. Fallback: most recent in-memory snapshot
  if (fromFallback || entries.length === 0) {
    const cached = getLatestSnapshotSync();
    const fallbackFees = cached
      ? reconstructFees(cached.p25Fee, cached.medianFee, cached.p75Fee)
      : [1000];
    entries = fallbackFees.map((fee) => ({ fee, programs: [] }));
  }

  // 5. Filter to program-relevant transactions (if transaction was provided)
  const { fees, programFiltered } = filterByPrograms(entries, programIds);

  // 6. Calculate
  const { fee, percentileUsed, snapshot, rawFees } = calculateFee(fees, speed, strategy, maxFee, computeUnits);

  // 7. Update cache & latest snapshot reference
  setCache(snapshot, entries);
  setLatestSnapshot(snapshot);

  return buildResult(fee, snapshot, percentileUsed, rawFees, includeStats, programFiltered);
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function buildResult(
  fee: number,
  snapshot: ReturnType<typeof calculateFee>["snapshot"],
  percentileUsed: number,
  rawFees: number[],
  includeStats: boolean,
  programFiltered: boolean
): EstimateFeeResult {
  const result: EstimateFeeResult = {
    fee,
    congestion: snapshot.congestionLevel,
    percentileUsed,
    sampleSize: rawFees.length,
    programFiltered,
  };

  if (includeStats) {
    result.stats = {
      avgFee: snapshot.avgFee,
      medianFee: snapshot.medianFee,
      distribution: buildDistribution(rawFees),
    };
  }

  return result;
}

function buildDistribution(sortedFees: number[]): FeeDistribution {
  const p = (n: number) => Math.round(percentile(sortedFees, n));
  return { p10: p(10), p25: p(25), p50: p(50), p75: p(75), p90: p(90), p95: p(95), p99: p(99) };
}

function reconstructFees(p25: number, median: number, p75: number): number[] {
  return [
    Math.round(p25 * 0.5),
    p25,
    Math.round((p25 + median) / 2),
    median,
    Math.round((median + p75) / 2),
    p75,
    Math.round(p75 * 1.5),
  ];
}
