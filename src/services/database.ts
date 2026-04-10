import { createClient, SupabaseClient } from "@supabase/supabase-js";
import { FeeSnapshot, FeeHistoryRow, CongestionLevel } from "../types";
import { getConfig } from "../config";

let _client: SupabaseClient | null = null;
let _persistInterval: ReturnType<typeof setInterval> | null = null;
let _latestSnapshot: FeeSnapshot | null = null;

function getClient(): SupabaseClient | null {
  const { supabaseUrl, supabaseKey } = getConfig();
  if (!supabaseUrl || !supabaseKey) return null;

  if (!_client) {
    _client = createClient(supabaseUrl, supabaseKey);
  }
  return _client;
}

function toRow(s: FeeSnapshot): Omit<FeeHistoryRow, "id"> {
  return {
    timestamp: s.timestamp,
    avg_fee: s.avgFee,
    median_fee: s.medianFee,
    p25_fee: s.p25Fee,
    p75_fee: s.p75Fee,
    congestion_level: s.congestionLevel,
    tx_count: s.txCount,
  };
}

function fromRow(row: FeeHistoryRow): FeeSnapshot {
  return {
    timestamp: row.timestamp,
    avgFee: row.avg_fee,
    medianFee: row.median_fee,
    p25Fee: row.p25_fee,
    p75Fee: row.p75_fee,
    congestionLevel: row.congestion_level as CongestionLevel,
    txCount: row.tx_count,
  };
}

export async function persistSnapshot(snapshot: FeeSnapshot): Promise<void> {
  const client = getClient();
  if (!client) return;

  const { error } = await client.from("fee_history").insert(toRow(snapshot));
  if (error) {
    console.error("[FEMA] Supabase insert error:", error.message);
  }
}

export async function getLatestSnapshot(): Promise<FeeSnapshot | null> {
  const client = getClient();
  if (!client) return null;

  const { data, error } = await client
    .from("fee_history")
    .select("*")
    .order("timestamp", { ascending: false })
    .limit(1)
    .single();

  if (error || !data) return null;
  return fromRow(data as FeeHistoryRow);
}

export async function getRecentHistory(limit = 100): Promise<FeeSnapshot[]> {
  const client = getClient();
  if (!client) return [];

  const { data, error } = await client
    .from("fee_history")
    .select("*")
    .order("timestamp", { ascending: false })
    .limit(limit);

  if (error || !data) return [];
  return (data as FeeHistoryRow[]).map(fromRow);
}

// Persist a snapshot every 10–30 s (default 15 s) in the background.
export function startPersistedInterval(
  getSnapshot: () => FeeSnapshot | null,
  intervalMs = 15_000
): void {
  if (_persistInterval) return;

  _persistInterval = setInterval(async () => {
    const snapshot = getSnapshot();
    if (snapshot) {
      await persistSnapshot(snapshot);
    }
  }, intervalMs);
}

export function stopPersistedInterval(): void {
  if (_persistInterval) {
    clearInterval(_persistInterval);
    _persistInterval = null;
  }
}

export function setLatestSnapshot(s: FeeSnapshot): void {
  _latestSnapshot = s;
}

export function getLatestSnapshotSync(): FeeSnapshot | null {
  return _latestSnapshot;
}
