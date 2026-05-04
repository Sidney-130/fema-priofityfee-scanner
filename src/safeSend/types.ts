import { Transaction, VersionedTransaction } from "@solana/web3.js";

// ─── Network & mode ───────────────────────────────────────────────────────────

export type SafeSendNetwork = "devnet" | "mainnet-beta";
export type SafeSendMode = "safe" | "fast";

// ─── Error classification ─────────────────────────────────────────────────────

export type ErrorType =
  | "INSUFFICIENT_FUNDS"
  | "BLOCKHASH_EXPIRED"
  | "COMPUTE_EXCEEDED"
  | "INVALID_INSTRUCTION"
  | "NETWORK_FAILURE"
  | "SEND_FAILED"
  | "SIGNING_REJECTED"
  | "CONFIRMATION_TIMEOUT"
  | "INVALID_INPUT"
  | "MAX_RETRIES_EXCEEDED"
  | "UNKNOWN";

// ─── Wallet adapter (compatible with Phantom, Backpack, etc.) ────────────────

export interface WalletAdapter {
  signTransaction<T extends Transaction | VersionedTransaction>(tx: T): Promise<T>;
}

// ─── Public API ───────────────────────────────────────────────────────────────

export interface SafeSendOptions {
  tx: Transaction | VersionedTransaction;
  wallet: WalletAdapter;
  network?: SafeSendNetwork;
  mode?: SafeSendMode;
  ai?: boolean;
}

export interface SafeSendError {
  type: ErrorType | string;
  logs?: string[];
  explanation?: string;
  suggestedFix?: string;
}

export interface SafeSendResult {
  success: boolean;
  signature?: string;
  network: SafeSendNetwork;
  retriesUsed: number;
  error?: SafeSendError;
}

// ─── Internal types ───────────────────────────────────────────────────────────

export interface SimulationError {
  type: ErrorType;
  logs: string[];
  recoverable: boolean;
}

export interface AIExplanation {
  explanation: string;
  fixSuggestion: string;
  confidenceScore: number;
}

export type ConfirmationStatus = "confirmed" | "expired" | "timeout";
