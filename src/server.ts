import express, { Request, Response, NextFunction } from "express";
import dotenv from "dotenv";
import { estimateFee, init } from "./index";
import { getRecentHistory } from "./services/database";
import { getConfig } from "./config";

dotenv.config();

// Initialise SDK from environment
init({
  rpcUrl: process.env.SOLANA_RPC_URL,
  cacheDurationMs: process.env.CACHE_DURATION_MS
    ? Number(process.env.CACHE_DURATION_MS)
    : undefined,
  supabaseUrl: process.env.SUPABASE_URL,
  supabaseKey: process.env.SUPABASE_KEY,
});

const app = express();
app.use(express.json());

// ─── GET /health ──────────────────────────────────────────────────────────────
app.get("/health", (_req: Request, res: Response) => {
  res.json({ status: "ok", rpcUrl: getConfig().rpcUrl });
});

// ─── GET /estimate-fee ────────────────────────────────────────────────────────
app.get("/estimate-fee", async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { speed, strategy, includeStats, maxFee } = req.query as Record<string, string>;

    const result = await estimateFee({
      speed: (speed as "slow" | "medium" | "fast") ?? "medium",
      strategy: (strategy as "cheap" | "balanced" | "aggressive") ?? "balanced",
      includeStats: includeStats === "true",
      maxFee: maxFee ? Number(maxFee) : undefined,
    });

    res.json(result);
  } catch (err) {
    next(err);
  }
});

// ─── GET /fees ────────────────────────────────────────────────────────────────
// Returns recent fee snapshots from Supabase
app.get("/fees", async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const history = await getRecentHistory(50);
    res.json(history);
  } catch (err) {
    next(err);
  }
});

// ─── GET /stats ───────────────────────────────────────────────────────────────
// Returns a comprehensive snapshot with stats
app.get("/stats", async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await estimateFee({ speed: "medium", includeStats: true });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

// ─── Error handler ────────────────────────────────────────────────────────────
app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  console.error("[FEMA server error]", err.message);
  res.status(500).json({ error: err.message });
});

const PORT = Number(process.env.PORT ?? 3000);
app.listen(PORT, () => {
  console.log(`[FEMA] Server running on http://localhost:${PORT}`);
  console.log(`[FEMA] RPC endpoint: ${getConfig().rpcUrl}`);
});

export default app;
