import { Transaction, VersionedTransaction } from "@solana/web3.js";
import type { SafeSendOptions } from "./types";

/**
 * Strip API keys from RPC URLs that may appear in error messages.
 * Helius and similar providers embed the key as ?api-key=<value>.
 */
export function sanitizeMessage(message: string): string {
  return message.replace(/([?&]api-key=)[^&\s"']*/gi, "$1***");
}

/**
 * Truncate simulation logs to prevent oversized payloads reaching the caller.
 * Keeps the first N lines which contain the most useful diagnostic info.
 */
export function truncateLogs(logs: string[], maxLines = 20): string[] {
  if (logs.length <= maxLines) return logs;
  return [
    ...logs.slice(0, maxLines),
    `... (${logs.length - maxLines} more lines truncated)`,
  ];
}

/** Validate safeSend inputs. Returns an error string or null if valid. */
export function validateInput(options: SafeSendOptions): string | null {
  if (!options.tx) return "options.tx is required";

  if (
    !(options.tx instanceof Transaction) &&
    !(options.tx instanceof VersionedTransaction)
  ) {
    return "options.tx must be a Transaction or VersionedTransaction instance";
  }

  if (!options.wallet) return "options.wallet is required";

  if (typeof options.wallet.signTransaction !== "function") {
    return "options.wallet must implement signTransaction()";
  }

  if (
    options.network !== undefined &&
    options.network !== "devnet" &&
    options.network !== "mainnet-beta"
  ) {
    return 'options.network must be "devnet" or "mainnet-beta"';
  }

  if (
    options.mode !== undefined &&
    options.mode !== "safe" &&
    options.mode !== "fast"
  ) {
    return 'options.mode must be "safe" or "fast"';
  }

  return null;
}
