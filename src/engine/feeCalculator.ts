import { Speed, Strategy, CongestionLevel, FeeSnapshot, FeeEntry } from "../types";

const MIN_PROGRAM_SAMPLES = 15; // minimum matches before we trust program-filtered data

/**
 * Filter a fee entry dataset to entries that share at least one program
 * with the target transaction. Falls back to the full dataset if too few matches.
 */
export function filterByPrograms(
  entries: FeeEntry[],
  programIds: string[]
): { fees: number[]; programFiltered: boolean } {
  if (programIds.length === 0) {
    return { fees: entries.map((e) => e.fee), programFiltered: false };
  }

  const targetSet = new Set(programIds);
  const matched = entries.filter((e) =>
    e.programs.some((p) => targetSet.has(p))
  );

  if (matched.length >= MIN_PROGRAM_SAMPLES) {
    return { fees: matched.map((e) => e.fee), programFiltered: true };
  }

  // Not enough program-specific samples — fall back to full network data
  return { fees: entries.map((e) => e.fee), programFiltered: false };
}

// ─── Percentile helpers ───────────────────────────────────────────────────────

export function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = (p / 100) * (sorted.length - 1);
  const lower = Math.floor(idx);
  const upper = Math.ceil(idx);
  if (lower === upper) return sorted[lower];
  return sorted[lower] + (sorted[upper] - sorted[lower]) * (idx - lower);
}

export function average(values: number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

// ─── Speed → base percentile ─────────────────────────────────────────────────

const SPEED_PERCENTILE: Record<Speed, number> = {
  slow: 25,
  medium: 50,
  fast: 75,
};

// ─── Strategy → percentile delta ─────────────────────────────────────────────

const STRATEGY_DELTA: Record<Strategy, number> = {
  cheap: -10,
  balanced: 0,
  aggressive: 15,
};

// ─── Congestion thresholds (microLamports avg) ────────────────────────────────

function deriveCongestion(medianFee: number, txCount: number): CongestionLevel {
  // Use median (not avg) so MEV outliers don't inflate congestion level
  if (medianFee > 100_000 || txCount > 1_000) return "high";
  if (medianFee > 10_000 || txCount > 300) return "medium";
  return "low";
}

// ─── Core calculation ─────────────────────────────────────────────────────────

export interface CalcResult {
  fee: number;
  percentileUsed: number;
  snapshot: FeeSnapshot;
  rawFees: number[];
}

export function calculateFee(
  rawFees: number[],
  speed: Speed,
  strategy: Strategy,
  maxFee?: number,
  computeUnits?: number
): CalcResult {
  let fees = rawFees.length > 0 ? [...rawFees].sort((a, b) => a - b) : [1];

  // Strip MEV/bot outliers above p99 so they don't distort p75/avg
  if (fees.length >= 10) {
    const cap = percentile(fees, 99);
    fees = fees.filter((f) => f <= cap);
  }

  const basePercentile = SPEED_PERCENTILE[speed];
  const delta = STRATEGY_DELTA[strategy];
  const targetPercentile = Math.max(1, Math.min(99, basePercentile + delta));

  let fee = Math.round(percentile(fees, targetPercentile));
  const avgFee = Math.round(average(fees));
  const medianFee = Math.round(percentile(fees, 50));
  const p25Fee = Math.round(percentile(fees, 25));
  const p75Fee = Math.round(percentile(fees, 75));

  // Scale by compute units if provided (fee is per-CU; default CU = 200_000)
  if (computeUnits && computeUnits !== 200_000) {
    fee = Math.round(fee * (computeUnits / 200_000));
  }

  // Apply maxFee cap
  if (maxFee !== undefined && fee > maxFee) {
    fee = maxFee;
  }

  // Ensure a sensible minimum (1 microLamport)
  fee = Math.max(1, fee);

  const congestionLevel = deriveCongestion(medianFee, fees.length);

  const snapshot: FeeSnapshot = {
    timestamp: new Date().toISOString(),
    avgFee,
    medianFee,
    p25Fee,
    p75Fee,
    congestionLevel,
    txCount: fees.length,
  };

  return { fee, percentileUsed: targetPercentile, snapshot, rawFees: fees };
}
