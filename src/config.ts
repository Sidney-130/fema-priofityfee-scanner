import { FemaConfig, SolanaCluster } from "./types";

const CLUSTER_RPC: Record<SolanaCluster, string> = {
  "mainnet-beta": "https://fema-rpc-proxy.fema-proxy.workers.dev",
  "devnet": "https://fema-rpc-proxy.fema-proxy.workers.dev",
};

const DEFAULT_CACHE_MS = 7000;

function resolveCluster(): SolanaCluster {
  const raw = process.env.SOLANA_CLUSTER ?? "mainnet-beta";
  if (raw === "devnet") return "devnet";
  return "mainnet-beta";
}

const HELIUS_RPC = "https://mainnet.helius-rpc.com/?api-key=";

function resolveRpc(cluster: SolanaCluster): string {
  if (process.env.SOLANA_RPC_URL) return process.env.SOLANA_RPC_URL;
  if (process.env.HELIUS_API_KEY) return `${HELIUS_RPC}${process.env.HELIUS_API_KEY}`;
  return CLUSTER_RPC[cluster];
}

const defaultCluster = resolveCluster();

let _config: FemaConfig = {
  cluster: defaultCluster,
  rpcUrl: resolveRpc(defaultCluster),
  cacheDurationMs: Number(process.env.CACHE_DURATION_MS ?? DEFAULT_CACHE_MS),
};

export function init(overrides: Partial<FemaConfig>): void {
  const cluster = overrides.cluster ?? _config.cluster;
  const rpcUrl = overrides.rpcUrl ?? resolveRpc(cluster);
  _config = { ..._config, ...overrides, cluster, rpcUrl };
}

export { CLUSTER_RPC };

export function getConfig(): FemaConfig {
  return _config;
}
