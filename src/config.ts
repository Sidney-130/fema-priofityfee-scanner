import dotenv from "dotenv";
import { FemaConfig } from "./types";

dotenv.config();

const DEFAULT_RPC = "https://api.mainnet-beta.solana.com";
const DEFAULT_CACHE_MS = 7000;

let _config: FemaConfig = {
  rpcUrl: process.env.SOLANA_RPC_URL ?? DEFAULT_RPC,
  cacheDurationMs: Number(process.env.CACHE_DURATION_MS ?? DEFAULT_CACHE_MS),
  supabaseUrl: process.env.SUPABASE_URL,
  supabaseKey: process.env.SUPABASE_KEY,
};

export function init(overrides: Partial<FemaConfig>): void {
  _config = { ..._config, ...overrides };
}

export function getConfig(): FemaConfig {
  return _config;
}
