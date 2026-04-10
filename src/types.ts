import { Transaction, VersionedTransaction } from "@solana/web3.js";
import { Protocol } from "./protocols";

// ─── Config ──────────────────────────────────────────────────────────────────

export interface FemaConfig {
  rpcUrl: string;
  cacheDurationMs: number;
  supabaseUrl?: string;
  supabaseKey?: string;
}

// ─── estimateFee options & result ────────────────────────────────────────────

export type Speed = "slow" | "medium" | "fast";
export type Strategy = "cheap" | "balanced" | "aggressive";
export type CongestionLevel = "low" | "medium" | "high";

export interface EstimateFeeOptions {
  speed?: Speed;
  strategy?: Strategy;
  includeStats?: boolean;
  maxFee?: number;
  transaction?: Transaction | VersionedTransaction;
  protocol?: Protocol;
}

export interface FeeDistribution {
  p10: number;
  p25: number;
  p50: number;
  p75: number;
  p90: number;
  p95: number;
  p99: number;
}

export interface FeeStats {
  avgFee: number;
  medianFee: number;
  distribution: FeeDistribution;
}

export interface EstimateFeeResult {
  fee: number;
  congestion: CongestionLevel;
  percentileUsed: number;
  sampleSize: number;
  programFiltered: boolean; // true = fee based on your specific program's traffic
  stats?: FeeStats;
}

// ─── Per-transaction fee entry (used internally for program-aware filtering) ──

export interface FeeEntry {
  fee: number;       // microLamports per CU
  programs: string[]; // base58 program IDs called by this transaction
}

// ─── Internal snapshot (stored in Supabase & cache) ──────────────────────────

export interface FeeSnapshot {
  timestamp: string;
  avgFee: number;
  medianFee: number;
  p25Fee: number;
  p75Fee: number;
  congestionLevel: CongestionLevel;
  txCount: number;
}

// ─── Supabase row shape ───────────────────────────────────────────────────────

export interface FeeHistoryRow {
  id?: number;
  timestamp: string;
  avg_fee: number;
  median_fee: number;
  p25_fee: number;
  p75_fee: number;
  congestion_level: CongestionLevel;
  tx_count: number;
}
