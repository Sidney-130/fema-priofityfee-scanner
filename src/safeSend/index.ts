import { Connection, Transaction, VersionedTransaction } from "@solana/web3.js";
import type {
  SafeSendOptions,
  SafeSendResult,
  SafeSendNetwork,
  SafeSendError,
  SimulationError,
  ConfirmationStatus,
  ErrorType,
} from "./types";
import { getConnection } from "./connection";
import { classifySimulationError } from "./errorClassifier";
import { applyFix } from "./autoFix";
import { explain } from "./aiExplainer";
import { sanitizeMessage, truncateLogs, validateInput } from "./utils";

// ─── Constants ────────────────────────────────────────────────────────────────

const MAX_RETRIES = 3;
const CONFIRMATION_TIMEOUT_MS = 60_000;
const CONFIRMATION_POLL_MS = 2_000;

// ─── Public API ───────────────────────────────────────────────────────────────

export async function safeSend(options: SafeSendOptions): Promise<SafeSendResult> {
  // ── STEP 1: INPUT NORMALIZATION ─────────────────────────────────────────────
  const validationError = validateInput(options);
  if (validationError) {
    return buildFailure(options.network ?? "devnet", 0, {
      type: "INVALID_INPUT",
      explanation: validationError,
    });
  }

  const { tx, wallet, network = "devnet", mode = "safe", ai = false } = options;
  const connection = getConnection(network);
  let workingTx: Transaction | VersionedTransaction = tx;
  let retriesUsed = 0;

  // ── STATE MACHINE ───────────────────────────────────────────────────────────
  for (;;) {
    if (retriesUsed > MAX_RETRIES) {
      return buildFailure(network, retriesUsed, { type: "MAX_RETRIES_EXCEEDED" });
    }

    // ── STEP 2: GET LATEST BLOCKHASH ──────────────────────────────────────────
    let lastValidBlockHeight = 0;

    try {
      const bh = await connection.getLatestBlockhash("confirmed");
      lastValidBlockHeight = bh.lastValidBlockHeight;
      attachBlockhash(workingTx, bh.blockhash, bh.lastValidBlockHeight);
    } catch (err) {
      const msg = sanitizeMessage((err as Error).message);

      if (mode === "fast" || retriesUsed >= MAX_RETRIES) {
        const aiFields = await fetchAIFields(ai, "NETWORK_FAILURE", [msg], network, retriesUsed + 1);
        return buildFailure(network, retriesUsed, {
          type: "NETWORK_FAILURE",
          logs: [msg],
          ...aiFields,
        });
      }

      retriesUsed++;
      continue;
    }

    // ── STEP 3: SIMULATION (CRITICAL GATE) ───────────────────────────────────
    let simError: SimulationError | null = null;

    try {
      const { err, logs } = await runSimulation(connection, workingTx);
      if (err !== null) {
        simError = classifySimulationError(truncateLogs(logs ?? []));
      }
    } catch (err) {
      const msg = sanitizeMessage((err as Error).message);
      simError = { type: "UNKNOWN", logs: [msg], recoverable: false };
    }

    // ── STEP 3A: FAILURE CLASSIFICATION ──────────────────────────────────────
    if (simError !== null) {
      if (!simError.recoverable || retriesUsed >= MAX_RETRIES) {
        const aiFields = await fetchAIFields(ai, simError.type, simError.logs, network, retriesUsed + 1);
        return buildFailure(network, retriesUsed, {
          type: simError.type,
          logs: simError.logs,
          ...aiFields,
        });
      }

      // ── STEP 4: AUTO-FIX ENGINE — re-enter loop at Step 3 ──────────────────
      workingTx = applyFix(workingTx, simError.type);
      retriesUsed++;
      continue;
    }

    // ── STEP 5: WALLET SIGNING (USER CONTROLLED — never bypassed) ────────────
    let signedTx: Transaction | VersionedTransaction;

    try {
      signedTx = await wallet.signTransaction(
        workingTx as Parameters<typeof wallet.signTransaction>[0]
      );
    } catch (err) {
      const msg = sanitizeMessage((err as Error).message);
      const aiFields = await fetchAIFields(ai, "SIGNING_REJECTED", [msg], network, retriesUsed + 1);
      return buildFailure(network, retriesUsed, {
        type: "SIGNING_REJECTED",
        logs: [msg],
        ...aiFields,
      });
    }

    // ── STEP 6: TRANSACTION SUBMISSION ───────────────────────────────────────
    let signature: string;

    try {
      const raw = serializeTx(signedTx);
      signature = await connection.sendRawTransaction(raw, {
        skipPreflight: true,          // safe — already simulated in Step 3
        preflightCommitment: "confirmed",
        maxRetries: 2,
      });
    } catch (err) {
      const msg = sanitizeMessage((err as Error).message);

      if (mode === "safe" && retriesUsed < MAX_RETRIES) {
        retriesUsed++;
        continue;
      }

      const aiFields = await fetchAIFields(ai, "SEND_FAILED", [msg], network, retriesUsed + 1);
      return buildFailure(network, retriesUsed, {
        type: "SEND_FAILED",
        logs: [msg],
        ...aiFields,
      });
    }

    // ── STEP 7: CONFIRMATION LOOP ─────────────────────────────────────────────
    const confirmResult = await waitForConfirmation(
      connection,
      signature,
      lastValidBlockHeight
    );

    if (confirmResult === "confirmed") {
      return { success: true, signature, network, retriesUsed };
    }

    // ── STEP 8: RETRY ENGINE (SAFE ONLY) ─────────────────────────────────────
    // Only retry when the blockhash provably expired — transaction is dead,
    // no risk of duplicating a confirmed send.
    if (confirmResult === "expired" && mode === "safe" && retriesUsed < MAX_RETRIES) {
      retriesUsed++;
      continue; // Step 2 attaches a fresh blockhash
    }

    // ── STEP 9: FINAL RESPONSE ────────────────────────────────────────────────
    const finalType: ErrorType =
      confirmResult === "expired" ? "BLOCKHASH_EXPIRED" : "CONFIRMATION_TIMEOUT";

    const aiFields = await fetchAIFields(ai, finalType, [], network, retriesUsed + 1);

    return buildFailure(network, retriesUsed, {
      type: finalType,
      ...(aiFields.explanation && {
        explanation: `Transaction (${signature}) could not be confirmed. ${aiFields.explanation}`,
        suggestedFix: aiFields.suggestedFix,
      }),
    });
  }
}

// ─── Internal helpers ─────────────────────────────────────────────────────────

/**
 * Fetch AI explanation fields when ai=true.
 * Returns an empty object when ai=false so callers can spread it safely.
 */
async function fetchAIFields(
  ai: boolean,
  type: ErrorType,
  logs: string[],
  network: string,
  attempts: number
): Promise<Pick<SafeSendError, "explanation" | "suggestedFix">> {
  if (!ai) return {};
  const data = await explain(type, logs, network, attempts);
  return { explanation: data.explanation, suggestedFix: data.fixSuggestion };
}

function attachBlockhash(
  tx: Transaction | VersionedTransaction,
  blockhash: string,
  lastValidBlockHeight: number
): void {
  if (tx instanceof Transaction) {
    tx.recentBlockhash = blockhash;
    tx.lastValidBlockHeight = lastValidBlockHeight;
  } else {
    tx.message.recentBlockhash = blockhash;
  }
}

function serializeTx(tx: Transaction | VersionedTransaction): Buffer | Uint8Array {
  if (tx instanceof Transaction) return tx.serialize();
  return (tx as VersionedTransaction).serialize();
}

async function runSimulation(
  connection: Connection,
  tx: Transaction | VersionedTransaction
): Promise<{ err: unknown; logs: string[] | null }> {
  // Cast required: web3.js has different overloads for Transaction vs VersionedTransaction.
  // sigVerify: false allows simulation of an unsigned transaction.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const res = await (connection.simulateTransaction as any)(
    tx,
    tx instanceof Transaction ? undefined : { sigVerify: false }
  );
  return { err: res.value.err ?? null, logs: res.value.logs ?? null };
}

async function waitForConfirmation(
  connection: Connection,
  signature: string,
  lastValidBlockHeight: number
): Promise<ConfirmationStatus> {
  const deadline = Date.now() + CONFIRMATION_TIMEOUT_MS;

  while (Date.now() < deadline) {
    try {
      const blockHeight = await connection.getBlockHeight("confirmed");
      if (blockHeight > lastValidBlockHeight) return "expired";

      const statuses = await connection.getSignatureStatuses([signature]);
      const status = statuses?.value?.[0];

      if (status?.err) return "timeout"; // on-chain execution error — not retriable
      if (
        status?.confirmationStatus === "confirmed" ||
        status?.confirmationStatus === "finalized"
      ) {
        return "confirmed";
      }
    } catch {
      // Transient RPC error — keep polling until deadline.
    }

    await sleep(CONFIRMATION_POLL_MS);
  }

  return "timeout";
}

function buildFailure(
  network: SafeSendNetwork,
  retriesUsed: number,
  error: SafeSendError
): SafeSendResult {
  return { success: false, network, retriesUsed, error };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
