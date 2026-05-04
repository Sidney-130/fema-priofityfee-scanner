import { Connection } from "@solana/web3.js";
import type { SafeSendNetwork } from "./types";

const HELIUS_ENDPOINTS: Record<SafeSendNetwork, string> = {
  "mainnet-beta": "https://mainnet.helius-rpc.com",
  devnet: "https://devnet.helius-rpc.com",
};

// Zero-config fallback — FEMA proxy is Helius-backed; no API key required.
const FEMA_PROXY = "https://fema-rpc-proxy.fema-proxy.workers.dev";

/**
 * Build the RPC URL for the given network.
 * Uses HELIUS_API_KEY env var when available; falls back to the FEMA proxy.
 * The URL is intentionally not exported — callers get a Connection, not a URL,
 * to prevent the API key from leaking into application code.
 */
function buildRpcUrl(network: SafeSendNetwork): string {
  const apiKey = process.env.HELIUS_API_KEY?.trim();
  if (apiKey) {
    return `${HELIUS_ENDPOINTS[network]}/?api-key=${apiKey}`;
  }
  return FEMA_PROXY;
}

export function getConnection(network: SafeSendNetwork): Connection {
  return new Connection(buildRpcUrl(network), "confirmed");
}
