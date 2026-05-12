import dotenv from "dotenv";
dotenv.config();

import fs from "fs";
import path from "path";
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

const KEYPAIR_PATH = path.join(__dirname, "test-keypair.json");
const MIN_BALANCE_SOL = 0.05; // airdrop only when below this

const W = 60;
const line = "─".repeat(W);
const pad = (s: string) => s.padEnd(W);

// ─── Persistent keypair ───────────────────────────────────────────────────────
// Saved to test-keypair.json (gitignored) so the same address is reused across
// runs — avoids hitting the devnet faucet rate limit (1 SOL/project/day).

function loadOrCreateKeypair(): Keypair {
  if (fs.existsSync(KEYPAIR_PATH)) {
    const raw = JSON.parse(fs.readFileSync(KEYPAIR_PATH, "utf-8")) as number[];
    return Keypair.fromSecretKey(Uint8Array.from(raw));
  }
  const kp = Keypair.generate();
  fs.writeFileSync(KEYPAIR_PATH, JSON.stringify(Array.from(kp.secretKey)));
  return kp;
}

// ─── Wallet adapter ───────────────────────────────────────────────────────────
// In production this is Phantom / Backpack / etc.
// In tests, we sign locally — private key never leaves this script.

function makeWallet(keypair: Keypair): WalletAdapter {
  return {
    signTransaction: async <T extends Transaction | VersionedTransaction>(
      tx: T
    ): Promise<T> => {
      if (tx instanceof Transaction) tx.sign(keypair);
      return tx;
    },
  };
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

async function ensureFunded(
  connection: Connection,
  pubkey: PublicKey,
  label: string
): Promise<void> {
  const balance = await connection.getBalance(pubkey);
  const sol = balance / LAMPORTS_PER_SOL;
  process.stdout.write(`  ${label} balance: ${sol.toFixed(4)} SOL`);

  if (sol >= MIN_BALANCE_SOL) {
    process.stdout.write(" — sufficient, skipping airdrop.\n");
    return;
  }

  process.stdout.write(" — requesting airdrop...");
  const sig = await connection.requestAirdrop(pubkey, 1 * LAMPORTS_PER_SOL);
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash();
  await connection.confirmTransaction({ signature: sig, blockhash, lastValidBlockHeight });
  process.stdout.write(" done.\n");
}

function header(title: string): void {
  console.log("\n┌" + line + "┐");
  console.log("│" + pad(`  ${title}`) + "│");
  console.log("└" + line + "┘");
}

function row(label: string, value: string): void {
  console.log(`  ${label.padEnd(18)} ${value}`);
}

// ─── Test 1: Successful SOL transfer ─────────────────────────────────────────

async function testHappyPath(
  connection: Connection,
  sender: Keypair
): Promise<void> {
  header("TEST 1 — Successful devnet SOL transfer");

  const recipient = Keypair.generate();
  console.log();
  console.log(`  Sender   : ${sender.publicKey.toBase58()}`);
  console.log(`  Recipient: ${recipient.publicKey.toBase58()}`);
  console.log();

  await ensureFunded(connection, sender.publicKey, "Sender");

  const tx = new Transaction().add(
    SystemProgram.transfer({
      fromPubkey: sender.publicKey,
      toPubkey: recipient.publicKey,
      lamports: 0.01 * LAMPORTS_PER_SOL,
    })
  );
  tx.feePayer = sender.publicKey;

  console.log();
  const result = await safeSend({
    tx,
    wallet: makeWallet(sender),
    network: NETWORK,
    mode: "safe",
  });

  console.log();
  if (result.success) {
    row("Status:", "SUCCESS");
    row("Signature:", result.signature!.slice(0, 24) + "...");
    row("Retries used:", String(result.retriesUsed));
    row("Network:", result.network);
  } else {
    row("Status:", "FAILED");
    row("Error type:", result.error?.type ?? "unknown");
    console.log("  Explanation:", result.error?.explanation);
  }
}

// ─── Test 2: AI diagnosis — insufficient funds ────────────────────────────────

async function testInsufficientFunds(): Promise<void> {
  header("TEST 2 — AI diagnosis: insufficient funds  (ai: true)");

  // Fresh keypair with zero balance — no airdrop, that's the point.
  const broke = Keypair.generate();
  const recipient = Keypair.generate();

  console.log();
  console.log(`  Sender  : ${broke.publicKey.toBase58()}  (empty wallet — intentional)`);
  console.log(`  Groq AI : ${process.env.GROQ_API_KEY ? "enabled" : "disabled — set GROQ_API_KEY"}`);
  console.log();
  console.log("  Simulating transaction and calling Groq for diagnosis...");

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
    mode: "fast",  // surface the error immediately, no retries
    ai: true,
  });

  console.log();
  row("Status:", "FAILED  (expected)");
  row("Error type:", result.error?.type ?? "unknown");
  console.log();
  console.log("  AI Explanation:");
  console.log(`    ${result.error?.explanation ?? "(none — GROQ_API_KEY not set)"}`);
  console.log();
  console.log("  AI Suggested Fix:");
  console.log(`    ${result.error?.suggestedFix ?? "(none)"}`);
}

// ─── Test 3: Compute exceeded + auto-fix ─────────────────────────────────────

async function testComputeExceeded(
  connection: Connection,
  sender: Keypair
): Promise<void> {
  header("TEST 3 — Compute exceeded → auto-fix → retry  (ai: true)");

  const recipient = Keypair.generate();
  console.log();
  console.log(`  Sender  : ${sender.publicKey.toBase58()}`);
  console.log(`  Groq AI : ${process.env.GROQ_API_KEY ? "enabled" : "disabled — set GROQ_API_KEY"}`);
  console.log();

  await ensureFunded(connection, sender.publicKey, "Sender");

  // CU limit of 1 guarantees the simulation fails with COMPUTE_EXCEEDED.
  // safeSend auto-fix will replace it with 400 000 and re-simulate.
  const tx = new Transaction().add(
    ComputeBudgetProgram.setComputeUnitLimit({ units: 1 }),
    SystemProgram.transfer({
      fromPubkey: sender.publicKey,
      toPubkey: recipient.publicKey,
      lamports: 0.005 * LAMPORTS_PER_SOL,
    })
  );
  tx.feePayer = sender.publicKey;

  console.log("  Sending with CU limit = 1  (auto-fix should bump it and succeed)...");
  console.log();

  const result = await safeSend({
    tx,
    wallet: makeWallet(sender),
    network: NETWORK,
    mode: "safe",
    ai: true,
  });

  console.log();
  if (result.success) {
    row("Status:", "SUCCESS  (auto-fix worked)");
    row("Signature:", result.signature!.slice(0, 24) + "...");
    row("Retries used:", String(result.retriesUsed));
  } else {
    row("Status:", "FAILED");
    row("Error type:", result.error?.type ?? "unknown");
    row("Retries used:", String(result.retriesUsed));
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

  // Single persistent keypair shared by tests that need a funded wallet.
  const sender = loadOrCreateKeypair();

  console.log("\n┌" + line + "┐");
  console.log("│" + pad("  FEMA — safeSend Test Suite") + "│");
  console.log("│" + pad("  Network : Solana Devnet") + "│");
  console.log(
    "│" +
      pad(
        `  AI      : ${
          process.env.GROQ_API_KEY
            ? "Groq  Llama 3.3-70b  (enabled)"
            : "disabled — add GROQ_API_KEY to .env"
        }`
      ) +
      "│"
  );
  console.log(
    "│" +
      pad(`  Keypair : ${sender.publicKey.toBase58().slice(0, 32)}...`) +
      "│"
  );
  console.log("└" + line + "┘");

  await testHappyPath(connection, sender);
  await testInsufficientFunds();
  await testComputeExceeded(connection, sender);

  console.log("\nAll tests complete.\n");
}

main().catch((err) => {
  console.error("\nTest runner error:", err.message ?? err);
  process.exit(1);
});
