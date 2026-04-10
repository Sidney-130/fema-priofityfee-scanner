import dotenv from "dotenv";
dotenv.config();

import { init, estimateFee, PROTOCOLS } from "./src/index";
import type { Protocol } from "./src/index";

init({ rpcUrl: process.env.SOLANA_RPC_URL ?? "https://api.mainnet-beta.solana.com" });

async function main() {
  process.stdout.write("\nFetching live fee data from Solana...\n");

  // General network fee (no protocol)
  const general = await estimateFee({ speed: "fast", strategy: "balanced", includeStats: true });
  const d = general.stats!.distribution;

  // Protocol-specific fees
  const protocols = Object.keys(PROTOCOLS) as Protocol[];
  const protocolResults = await Promise.all(
    protocols.map(async (protocol) => {
      const result = await estimateFee({ speed: "fast", strategy: "balanced", protocol });
      return { protocol, result };
    })
  );

  const W = 56;
  const pad = (s: string) => s.padEnd(W);
  const congestionLabel =
    general.congestion === "low"    ? "LOW    — Network is quiet. Fees are cheap." :
    general.congestion === "medium" ? "MEDIUM — Network is moderately busy." :
                                      "HIGH   — Network is congested. Fees are elevated.";

  console.clear();
  console.log("┌" + "─".repeat(W) + "┐");
  console.log("│" + pad("  FEMA Priority Fee Report") + "│");
  console.log("│" + pad("  Solana Mainnet — Live Data") + "│");
  console.log("├" + "─".repeat(W) + "┤");
  console.log("│" + pad("  NETWORK CONDITIONS") + "│");
  console.log("│" + pad(`  Congestion : ${congestionLabel}`) + "│");
  console.log("│" + pad(`  Samples    : ${general.sampleSize.toLocaleString()} transactions analyzed`) + "│");
  console.log("├" + "─".repeat(W) + "┤");
  console.log("│" + pad("  GENERAL FEE DISTRIBUTION  (microLamports / CU)") + "│");
  console.log("│" + pad("") + "│");
  console.log("│" + pad(`  p25  ${d.p25.toLocaleString().padStart(12)} μL/CU   → slow transactions`) + "│");
  console.log("│" + pad(`  p50  ${d.p50.toLocaleString().padStart(12)} μL/CU   → medium transactions`) + "│");
  console.log("│" + pad(`  p75  ${d.p75.toLocaleString().padStart(12)} μL/CU   → fast transactions`) + "│");
  console.log("│" + pad(`  p99  ${d.p99.toLocaleString().padStart(12)} μL/CU   → MEV bots (ignored)`) + "│");
  console.log("├" + "─".repeat(W) + "┤");
  console.log("│" + pad("  FEE BY PROTOCOL  (fast + balanced, microLamports / CU)") + "│");
  console.log("│" + pad("") + "│");

  for (const { protocol, result } of protocolResults) {
    const info = PROTOCOLS[protocol];
    const filtered = result.programFiltered ? "filtered" : "network fallback";
    const label = `  ${info.name.padEnd(22)} ${result.fee.toLocaleString().padStart(10)} μL/CU   (${filtered})`;
    console.log("│" + pad(label) + "│");
  }

  const mostExpensive = protocolResults.reduce((a, b) => a.result.fee > b.result.fee ? a : b);
  const cheapest = protocolResults.reduce((a, b) => a.result.fee < b.result.fee ? a : b);
  const filteredCount = protocolResults.filter((r) => r.result.programFiltered).length;

  console.log("├" + "─".repeat(W) + "┤");
  console.log("│" + pad("  WHAT THIS TELLS YOU") + "│");
  console.log("│" + pad("") + "│");
  console.log("│" + pad(`  Most expensive right now : ${PROTOCOLS[mostExpensive.protocol].name} at ${mostExpensive.result.fee.toLocaleString()} μL/CU`) + "│");
  console.log("│" + pad(`  Cheapest right now       : ${PROTOCOLS[cheapest.protocol].name} at ${cheapest.result.fee.toLocaleString()} μL/CU`) + "│");
  console.log("│" + pad(`  Protocols with live data : ${filteredCount} of ${protocols.length} filtered from real txs`) + "│");
  console.log("│" + pad(`  Remaining               : used full network (not enough samples)`) + "│");
  console.log("└" + "─".repeat(W) + "┘\n");
}

main().catch(console.error);
