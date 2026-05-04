import type { ErrorType, SimulationError } from "./types";

// Error types that can be automatically recovered from.
const RECOVERABLE = new Set<ErrorType>(["BLOCKHASH_EXPIRED", "COMPUTE_EXCEEDED"]);

/**
 * Pure function — converts raw simulation logs into a structured SimulationError.
 * Order matters: more specific patterns are checked before UNKNOWN.
 */
export function classifySimulationError(logs: string[]): SimulationError {
  const type = detectType(logs);
  return { type, logs, recoverable: RECOVERABLE.has(type) };
}

function detectType(logs: string[]): ErrorType {
  const text = logs.join(" ").toLowerCase();

  if (
    text.includes("insufficient funds") ||
    text.includes("insufficient lamports") ||
    text.includes("0x1") // common Solana insufficient-funds error code
  ) {
    return "INSUFFICIENT_FUNDS";
  }

  if (
    text.includes("blockhash not found") ||
    text.includes("blockhash expired") ||
    text.includes("recent blockhash") ||
    text.includes("blockhashnot")
  ) {
    return "BLOCKHASH_EXPIRED";
  }

  if (
    text.includes("exceeded") &&
    (text.includes("compute") || text.includes("budget") || text.includes("units"))
  ) {
    return "COMPUTE_EXCEEDED";
  }

  if (
    text.includes("invalid instruction") ||
    text.includes("invalid program id") ||
    text.includes("incorrect program id") ||
    text.includes("unknown instruction")
  ) {
    return "INVALID_INSTRUCTION";
  }

  return "UNKNOWN";
}
