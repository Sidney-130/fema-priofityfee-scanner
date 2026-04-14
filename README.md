# FEMA — Fee Estimation & Management for Solana

FEMA is a TypeScript SDK that calculates optimal priority fees for Solana transactions in real time. Instead of hardcoding a fee or guessing, developers install FEMA and call one function to get the right fee based on what the network is actually paying right now.

Supports **mainnet-beta** and **devnet**.

---

## The Problem

Every Solana transaction can include a priority fee, a tip paid to validators to land the transaction faster. Set it too low and your transaction gets stuck or dropped. Set it too high and you overpay.

The fee you need also depends on what kind of transaction you are sending. A Jupiter swap competes with other Jupiter swaps. An NFT mint competes with other NFT mints. They are not in the same queue, so they should not use the same fee.

FEMA solves this by scanning recent blocks, building a real fee distribution, and giving you a number you can use directly.

---

## How It Works

1. FEMA connects to Solana via a built-in Helius-backed RPC proxy — no API key or RPC setup required
2. For each transaction in the last 30 blocks it extracts the fee paid in microLamports per compute unit
3. It sorts these into a distribution and computes percentiles (p25, p50, p75)
4. If you specify a protocol or pass your transaction, it filters the data to only transactions that used the same programs as yours
5. It returns the fee at the percentile matching your chosen speed and strategy

Results are cached for 7 seconds to avoid hammering the RPC on every call.

---

## Installation

```bash
npm install fema-pf-calc
```

---

## Quick Start

```ts
import { init, estimateFee } from "fema-pf-calc";
import { ComputeBudgetProgram } from "@solana/web3.js";

// Configure once at app startup
init({ cluster: "mainnet-beta" }); // no RPC setup needed

// Get the recommended fee
const { fee } = await estimateFee({ speed: "fast", strategy: "balanced" });

// Apply it to your transaction
const priorityIx = ComputeBudgetProgram.setComputeUnitPrice({
  microLamports: fee,
});
```

That is all a developer needs to do. No RPC key, no math, no guessing.

---

## Options

```ts
const result = await estimateFee({
  speed: "fast",            // "slow" | "medium" | "fast"
  strategy: "balanced",     // "cheap" | "balanced" | "aggressive"
  protocol: "jupiter",      // see supported protocols below
  transaction: myTransaction, // pass your actual tx for automatic protocol detection
  maxFee: 500_000,          // optional cap in microLamports
  includeStats: true,       // include full distribution in response
});
```

### Speed

| Speed    | Percentile | What it means                                       |
| -------- | ---------- | --------------------------------------------------- |
| `slow`   | p25        | Cheaper. May take a few blocks to land.             |
| `medium` | p50        | Balanced. Lands within a couple of blocks.          |
| `fast`   | p75        | More expensive. Designed to land in the next block. |

### Strategy

| Strategy     | Adjustment            | What it means                                                             |
| ------------ | --------------------- | ------------------------------------------------------------------------- |
| `cheap`      | −10 percentile points | Slightly undercut the target. Risk: might not land if the network spikes. |
| `balanced`   | none                  | Hit the target exactly. Safe default for most use cases.                  |
| `aggressive` | +15 percentile points | Slightly overpay to guarantee landing.                                    |

---

## Protocol-Aware Estimation

The most powerful feature of FEMA. When you specify a protocol, FEMA filters the fee data to only transactions that used the same programs — giving you a fee based on your actual competition, not the whole network.

```ts
// Jupiter swap
const { fee: swapFee } = await estimateFee({
  speed: "fast",
  protocol: "jupiter",
});

// NFT mint
const { fee: nftFee } = await estimateFee({ speed: "fast", protocol: "nft" });

// Pump.fun trade
const { fee: pumpFee } = await estimateFee({
  speed: "fast",
  protocol: "pumpfun",
});
```

Alternatively, pass your actual transaction and FEMA will detect the protocol automatically:

```ts
const { fee } = await estimateFee({
  speed: "fast",
  transaction: mySwapTransaction,
});
```

### Supported Protocols

| Protocol   | Programs Included                                   |
| ---------- | --------------------------------------------------- |
| `jupiter`  | Jupiter V4, Jupiter V6                              |
| `raydium`  | Raydium AMM V4, AMM V5, CLMM                        |
| `orca`     | Orca Whirlpool, Orca V1                             |
| `nft`      | Token Metadata, Candy Machine V2/V3, Auction House  |
| `pumpfun`  | Pump.fun                                            |
| `openbook` | OpenBook V1, OpenBook V2                            |
| `system`   | System Program (SOL transfers)                      |
| `token`    | Token Program, Token 2022, Associated Token Program |

---

## Response

```ts
{
  fee: 253637,              // microLamports per CU — pass directly to setComputeUnitPrice
  congestion: "high",       // "low" | "medium" | "high"
  percentileUsed: 75,       // which percentile was used
  sampleSize: 1203,         // number of transactions analyzed
  programFiltered: true,    // true = fee is based on your protocol's txs specifically

  // only included when includeStats: true
  stats: {
    avgFee: 180000,
    medianFee: 28844,
    distribution: {
      p10: 1200,
      p25: 5011,
      p50: 28844,
      p75: 253637,
      p90: 480000,
      p95: 820000,
      p99: 2100000,
    }
  }
}
```

The `fee` value is in **microLamports per compute unit** — the exact unit that `ComputeBudgetProgram.setComputeUnitPrice` expects. No conversion needed.

---

## Configuration

```ts
init({
  cluster: "mainnet-beta",      // "mainnet-beta" | "devnet" (default: "mainnet-beta")
  rpcUrl: "https://your-rpc.com", // optional — bring your own RPC to override the default
  cacheDurationMs: 7000,        // how long to cache results in ms (default: 7000)
});
```

You can also override the RPC via environment variables:

```env
# Optional: use your own RPC provider (overrides the built-in default)
SOLANA_RPC_URL=https://your-custom-rpc.com

# Or use your own Helius API key
HELIUS_API_KEY=your-api-key-here

# Network: mainnet-beta (default) or devnet
SOLANA_CLUSTER=mainnet-beta

# How long to cache fee data in milliseconds (default: 7000)
CACHE_DURATION_MS=7000
```

---

## Sample Code

```ts
import express from "express";
import { init, estimateFee } from "fema-pf-calc";
import { ComputeBudgetProgram } from "@solana/web3.js";

const app = express();

init({ cluster: "mainnet-beta" }); // no RPC setup needed

app.get("/fee", async (req, res) => {
  try {
    const { fee } = await estimateFee({ speed: "fast", strategy: "balanced" });

    const priorityIx = ComputeBudgetProgram.setComputeUnitPrice({
      microLamports: fee,
    });

    res.json({ fee, priorityIx });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
});

app.listen(8000, () => {
  console.log("Server is running on port http://localhost:8000");
});

export default app;
```

---

## Project Structure

```
src/
├── index.ts              # SDK entry point — estimateFee() and init()
├── types.ts              # TypeScript types and interfaces
├── config.ts             # Configuration and RPC resolution
├── protocols.ts          # Known protocol registry (Jupiter, Raydium, etc.)
├── engine/
│   └── feeCalculator.ts  # Percentile math, strategy modifiers, outlier filtering
└── services/
    ├── solana.ts         # RPC data fetching and block scanning
    ├── cache.ts          # In-memory TTL cache
    └── database.ts       # In-memory snapshot store and fallback
```

---

## License

MIT
