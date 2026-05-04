import {
  Transaction,
  VersionedTransaction,
  ComputeBudgetProgram,
} from "@solana/web3.js";
import type { ErrorType } from "./types";

const MAX_COMPUTE_UNITS = 1_400_000;
const DEFAULT_COMPUTE_UNITS = 400_000;
const COMPUTE_UNIT_SCALE_FACTOR = 1.5;

// Discriminator byte for ComputeBudgetProgram.setComputeUnitLimit
const SET_UNIT_LIMIT_DISCRIMINATOR = 2;

/**
 * Apply an automatic fix for a recoverable simulation error.
 *
 * BLOCKHASH_EXPIRED — no-op here; the state machine's Step 2 always refreshes
 * the blockhash at the top of every retry iteration, so no extra RPC call needed.
 *
 * COMPUTE_EXCEEDED — adds or increases the SetComputeUnitLimit instruction.
 * Only possible for legacy Transaction; VersionedTransaction messages are
 * compiled and cannot be modified post-construction.
 */
export function applyFix(
  tx: Transaction | VersionedTransaction,
  errorType: ErrorType
): Transaction | VersionedTransaction {
  if (errorType === "COMPUTE_EXCEEDED") {
    return increaseComputeBudget(tx);
  }
  // BLOCKHASH_EXPIRED: Step 2 handles this — return unchanged.
  return tx;
}

function increaseComputeBudget(
  tx: Transaction | VersionedTransaction
): Transaction | VersionedTransaction {
  if (!(tx instanceof Transaction)) {
    // VersionedTransaction messages are immutable after compilation.
    // Callers should build the transaction with a sufficient compute budget upfront.
    return tx;
  }

  const BUDGET_PROGRAM_ID = ComputeBudgetProgram.programId.toBase58();

  const existingIdx = tx.instructions.findIndex(
    (ix) =>
      ix.programId.toBase58() === BUDGET_PROGRAM_ID &&
      ix.data.length >= 5 &&
      ix.data[0] === SET_UNIT_LIMIT_DISCRIMINATOR
  );

  if (existingIdx >= 0) {
    const current = new DataView(
      tx.instructions[existingIdx].data.buffer,
      tx.instructions[existingIdx].data.byteOffset
    ).getUint32(1, true);

    const increased = Math.min(
      Math.round(current * COMPUTE_UNIT_SCALE_FACTOR),
      MAX_COMPUTE_UNITS
    );

    tx.instructions[existingIdx] = ComputeBudgetProgram.setComputeUnitLimit({
      units: increased,
    });
  } else {
    tx.instructions.unshift(
      ComputeBudgetProgram.setComputeUnitLimit({ units: DEFAULT_COMPUTE_UNITS })
    );
  }

  return tx;
}
