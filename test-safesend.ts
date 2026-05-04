import dotenv from "dotenv";
dotenv.config();

import {
  Keypair,
  Transaction,
  SystemProgram,
  LAMPORTS_PER_SOL,
  Connection,
  PublicKey,
  ComputeBudgetProgram,
  VersionedTransaction,
} from "@solana/web3.js";
import { safeSend } from "./src/index";
import type { SafeSendNetwork, WalletAdapter } from "./src/index";

// ─── Config ───────────────────────────────────────────────────────────────────

const NETWORK: SafeSendNetwork = "devnet";
const DEVNET_RPC = process.env.HELIUS_API_KEY
  ? `https://devnet.helius-rpc.com/?api-key=${process.env.HELIUS_API_KEY}`
  : "https://api.devnet.solana.com";

const W = 60;
const line = "─".repeat(W);
const pad = (s: string) => s.padEnd(W);

// ─── Wallet adapter for testing ───────────────────────────────────────────────
// In production, this comes from Phantom / Backpack / etc.
// In tests, we sign locally with a Keypair — private key never leaves this script.

function makeWallet(keypair: Keypair): WalletAdapter {
  return {
    signTransaction: async <T extends Transaction | VersionedTransaction>(tx: T): Promise<T> => {
      if (tx instanceof Transaction) {
        tx.sign(keypair);
      }
      // VersionedTransaction signing requires keypair.sign() separately;
      // omitted here since all test txs are legacy Transactions.
      return tx;
    },
  };
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

async function airdrop(connection: Connection, pubkey: PublicKey, sol: number): Promise<void> {
  process.stdout.write(`  Requesting ${sol} SOL airdrop...`);
  const sig = await connection.requestAirdrop(pubkey, sol * LAMPORTS_PER_SOL);
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash();
  await connection.confirmTransaction({ signature: sig, blockhash, lastValidBlockHeight });
  process.stdout.write(" done.\n");
}

function header(title: string): void {
  console.log("\n┌" + line + "┐");
  console.log("│" + pad(`  ${title}`) + "│");
  console.log("└" + line + "┘");
}

function printResult(label: string, value: string, indent = 2): void {
  const prefix = " ".repeat(indent);
  console.log(`${prefix}${label.padEnd(18)} ${value}`);
}

// ─── Test 1: Successful SOL transfer ─────────────────────────────────────────

async function testHappyPath(connection: Connection): Promise<void> {
  header("TEST 1 — Successful devnet SOL transfer");

  const sender = Keypair.generate();
  const recipient = Keypair.generate();

  console.log();
  console.log(`  Sender  : ${sender.publicKey.toBase58()}`);
  console.log(`  Recipient: ${recipient.publicKey.toBase58()}`);
  console.log();

  await airdrop(connection, sender.publicKey, 0.1);

  const tx = new Transaction().add(
    SystemProgram.transfer({
      fromPubkey: sender.publicKey,
      toPubkey: recipient.publicKey,
      lamports: 0.01 * LAMPORTS_PER_SOL,
    })
  );
  tx.feePayer = sender.publicKey;

  const result = await safeSend({
    tx,
    wallet: makeWallet(sender),
    network: NETWORK,
    mode: "safe",
  });

  console.log();
  if (result.success) {
    printResult("Status:", "SUCCESS");
    printResult("Signature:", result.signature!.slice(0, 20) + "...");
    printResult("Retries used:", String(result.retriesUsed));
    printResult("Network:", result.network);
  } else {
    printResult("Status:", "FAILED");
    printResult("Error type:", result.error?.type ?? "unknown");
    console.log("  Details:", result.error?.explanation);
  }
}

// ─── Test 2: AI diagnosis — insufficient funds ────────────────────────────────

async function testInsufficientFunds(): Promise<void> {
  header("TEST 2 — AI diagnosis: insufficient funds (ai: true)");

  const broke = Keypair.generate(); // no airdrop — wallet has no SOL
  const recipient = Keypair.generate();

  console.log();
  console.log(`  Sender  : ${broke.publicKey.toBase58()} (empty wallet)`);
  console.log(`  GROQ_API_KEY set: ${!!process.env.GROQ_API_KEY}`);
  console.log();
  console.log("  Simulating & calling Groq for diagnosis...");
  console.log();

  const tx = new Transaction().add(
    SystemProgram.transfer({
      fromPubkey: broke.publicKey,
      toPubkey: recipient.publicKey,
      lamports: 0.05 * LAMPORTS_PER_SOL,
    })
  );
  tx.feePayer = broke.publicKey;

  const result = await safeSend({
    tx,
    wallet: makeWallet(broke),
    network: NETWORK,
    mode: "fast",   // fast = no retries, surface the error immediately
    ai: true,       // trigger Groq analysis
  });

  console.log();
  printResult("Status:", "FAILED (expected)");
  printResult("Error type:", result.error?.type ?? "unknown");
  console.log();
  console.log("  AI Explanation:");
  console.log(`    ${result.error?.explanation ?? "(none)"}`);
  console.log();
  console.log("  AI Suggested Fix:");
  console.log(`    ${result.error?.suggestedFix ?? "(none)"}`);
}

// ─── Test 3: AI diagnosis — compute exceeded ──────────────────────────────────

async function testComputeExceeded(connection: Connection): Promise<void> {
  header("TEST 3 — AI diagnosis: compute exceeded + auto-fix (ai: true)");

  const sender = Keypair.generate();
  const recipient = Keypair.generate();

  console.log();
  console.log(`  Sender  : ${sender.publicKey.toBase58()}`);
  console.log();

  await airdrop(connection, sender.publicKey, 0.1);

  // Force a compute budget that is impossibly low (1 CU) so simulation fails.
  const tx = new Transaction().add(
    ComputeBudgetProgram.setComputeUnitLimit({ units: 1 }),  // way too low
    SystemProgram.transfer({
      fromPubkey: sender.publicKey,
      toPubkey: recipient.publicKey,
      lamports: 0.01 * LAMPORTS_PER_SOL,
    })
  );
  tx.feePayer = sender.publicKey;

  console.log("  Sending with CU limit = 1 (auto-fix should increase it and retry)...");
  console.log();

  const result = await safeSend({
    tx,
    wallet: makeWallet(sender),
    network: NETWORK,
    mode: "safe",  // safe = retries with auto-fix applied
    ai: true,
  });

  console.log();
  if (result.success) {
    printResult("Status:", "SUCCESS (auto-fix worked)");
    printResult("Signature:", result.signature!.slice(0, 20) + "...");
    printResult("Retries used:", String(result.retriesUsed));
  } else {
    printResult("Status:", "FAILED");
    printResult("Error type:", result.error?.type ?? "unknown");
    printResult("Retries used:", String(result.retriesUsed));
    console.log();
    console.log("  AI Explanation:");
    console.log(`    ${result.error?.explanation ?? "(none)"}`);
    console.log();
    console.log("  AI Suggested Fix:");
    console.log(`    ${result.error?.suggestedFix ?? "(none)"}`);
  }
}

// ─── Runner ───────────────────────────────────────────────────────────────────

async function main(): Promise<void> {
  const connection = new Connection(DEVNET_RPC, "confirmed");

  console.log("\n┌" + line + "┐");
  console.log("│" + pad("  FEMA — safeSend Test Suite") + "│");
  console.log("│" + pad("  Network : Solana Devnet") + "│");
  console.log("│" + pad(`  AI mode : ${process.env.GROQ_API_KEY ? "enabled (Groq Llama 3.3-70b)" : "disabled — set GROQ_API_KEY to enable"}`) + "│");
  console.log("└" + line + "┘");

  await testHappyPath(connection);
  await testInsufficientFunds();
  await testComputeExceeded(connection);

  console.log("\nAll tests complete.\n");
}

main().catch((err) => {
  console.error("\nTest runner error:", err);
  process.exit(1);
});
