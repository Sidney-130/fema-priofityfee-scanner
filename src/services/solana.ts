import {
  Connection,
  Transaction,
  VersionedTransaction,
  ComputeBudgetProgram,
  PublicKey,
} from "@solana/web3.js";
import { getConfig } from "../config";
import { FeeEntry } from "../types";

let _connection: Connection | null = null;

function getConnection(): Connection {
  if (!_connection) {
    _connection = new Connection(getConfig().rpcUrl, "confirmed");
  }
  return _connection;
}

export function resetConnection(): void {
  _connection = null;
}

/**
 * Fetch fee entries from recent blocks.
 *
 * - needsProgramData = false (no protocol/transaction passed):
 *   Uses getRecentPrioritizationFees — fast, no program info needed.
 *
 * - needsProgramData = true (protocol or transaction passed):
 *   Uses full block scan so each entry carries program IDs for accurate filtering.
 */
export async function fetchRecentPriorityFees(
  blockCount: number = 30,
  needsProgramData: boolean = false
): Promise<FeeEntry[]> {
  const connection = getConnection();

  if (!needsProgramData) {
    // Fast path — just need general fee distribution
    try {
      const recentFees = await connection.getRecentPrioritizationFees();
      if (recentFees.length > 0) {
        const entries: FeeEntry[] = recentFees
          .slice(0, blockCount)
          .filter((e) => e.prioritizationFee > 0)
          .map((e) => ({ fee: e.prioritizationFee, programs: [] }));
        if (entries.length >= 10) return entries;
      }
    } catch {
      // fall through to block scan
    }
  }

  // Program-aware path — full block scan with program IDs per transaction
  return scanBlocks(connection, blockCount);
}

async function scanBlocks(
  connection: Connection,
  blockCount: number
): Promise<FeeEntry[]> {
  const slot = await connection.getSlot();
  const targetSlots: number[] = [];

  for (let i = 0; i < blockCount; i++) {
    targetSlots.push(slot - i);
  }

  const entries: FeeEntry[] = [];

  await Promise.all(
    targetSlots.map(async (s) => {
      try {
        const block = await connection.getBlock(s, {
          maxSupportedTransactionVersion: 0,
          rewards: false,
          transactionDetails: "full",
        });

        if (!block?.transactions) return;

        for (const tx of block.transactions) {
          const meta = tx.meta as typeof tx.meta & {
            computeUnitsConsumed?: number;
          };
          if (!meta) continue;

          const totalFeeLamports = meta.fee ?? 0;
          const cuConsumed = meta.computeUnitsConsumed ?? 0;

          const sigCount =
            "signatures" in tx.transaction
              ? (tx.transaction as { signatures: unknown[] }).signatures.length
              : 1;
          const baseFee = 5_000 * sigCount;
          const priorityFeeLamports = totalFeeLamports - baseFee;

          if (priorityFeeLamports <= 0 || cuConsumed <= 0) continue;

          const microLamportsPerCU = Math.round(
            (priorityFeeLamports * 1_000_000) / cuConsumed
          );

          if (microLamportsPerCU <= 0) continue;

          // Extract program IDs from the transaction's instructions
          const programs = extractProgramIdsFromBlock(tx.transaction);

          entries.push({ fee: microLamportsPerCU, programs });
        }
      } catch {
        // skip failed blocks silently
      }
    })
  );

  return entries;
}

/** Pull program IDs out of a raw block transaction (legacy or versioned). */
function extractProgramIdsFromBlock(
  tx: unknown
): string[] {
  try {
    const t = tx as {
      message?: {
        accountKeys?: Array<{ toBase58?: () => string } | PublicKey>;
        instructions?: Array<{ programIdIndex: number }>;
        compiledInstructions?: Array<{ programIdIndex: number }>;
        staticAccountKeys?: PublicKey[];
      };
    };

    const msg = t.message;
    if (!msg) return [];

    // Account key list (legacy)
    const keys: string[] = (msg.accountKeys ?? msg.staticAccountKeys ?? []).map(
      (k) => (typeof (k as { toBase58?: () => string }).toBase58 === "function"
        ? (k as { toBase58: () => string }).toBase58()
        : String(k))
    );

    const ixs = msg.instructions ?? msg.compiledInstructions ?? [];
    const programIds = new Set<string>();

    for (const ix of ixs) {
      const id = keys[ix.programIdIndex];
      if (id) programIds.add(id);
    }

    return Array.from(programIds);
  } catch {
    return [];
  }
}

/**
 * Extract program IDs from a user-supplied Transaction or VersionedTransaction.
 * This is what we use to filter the fee dataset to relevant transactions.
 */
export function extractProgramIds(
  tx: Transaction | VersionedTransaction
): string[] {
  try {
    if (tx instanceof Transaction) {
      return [
        ...new Set(tx.instructions.map((ix) => ix.programId.toBase58())),
      ];
    }

    // VersionedTransaction
    const msg = tx.message;
    const keys = msg.staticAccountKeys.map((k) => k.toBase58());
    return [
      ...new Set(
        msg.compiledInstructions.map((ix) => keys[ix.programIdIndex])
      ),
    ];
  } catch {
    return [];
  }
}

/**
 * Estimate the compute units a transaction is likely to consume.
 * Parses ComputeBudgetProgram instructions if present; otherwise returns a default.
 */
export function estimateComputeUnits(
  tx: Transaction | VersionedTransaction
): number {
  const DEFAULT_CU = 200_000;

  try {
    const instructions =
      tx instanceof Transaction
        ? tx.instructions
        : (tx as VersionedTransaction).message.compiledInstructions;

    const COMPUTE_BUDGET_PROGRAM_ID = ComputeBudgetProgram.programId;

    for (const ix of instructions) {
      const programId =
        "programId" in ix
          ? (ix as { programId: PublicKey }).programId
          : null;

      if (programId && programId.equals(COMPUTE_BUDGET_PROGRAM_ID)) {
        const data =
          "data" in ix ? (ix as { data: Uint8Array }).data : new Uint8Array();

        // Instruction type 2 = SetComputeUnitLimit
        if (data[0] === 2 && data.length >= 5) {
          return new DataView(data.buffer, data.byteOffset).getUint32(1, true);
        }
      }
    }
  } catch {
    // ignore parse errors
  }

  return DEFAULT_CU;
}
