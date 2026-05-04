import Groq from "groq-sdk";
import type { ErrorType, AIExplanation } from "./types";

const MODEL = "llama-3.3-70b-versatile";

const SYSTEM_PROMPT = `You are a Solana blockchain transaction diagnostics expert.

You receive failed Solana transaction data — error type, simulation logs, network, and attempt count — and you return a precise diagnosis.

Respond ONLY with a valid JSON object in this exact shape:
{
  "explanation": "<1–2 sentences explaining the root cause>",
  "fixSuggestion": "<specific, actionable steps the developer should take now>",
  "confidenceScore": <float 0.0–1.0>
}

Rules:
- Read the simulation logs carefully. Programs emit custom error codes and messages — use them.
- Do not repeat the error type label verbatim. Explain WHY it happened.
- fixSuggestion must be concrete (e.g. "Add ComputeBudgetProgram.setComputeUnitLimit({ units: 400000 }) as the first instruction").
- confidenceScore reflects how certain you are given the available log detail.
- No markdown, no prose outside the JSON.`;

let _client: Groq | null = null;

function getClient(): Groq {
  if (!_client) {
    _client = new Groq({ apiKey: process.env.GROQ_API_KEY });
  }
  return _client;
}

/**
 * Use Groq (Llama 3.3-70b) to analyze a Solana transaction failure.
 * AI layer is post-process only — it never mutates transactions or controls retries.
 *
 * Falls back gracefully when GROQ_API_KEY is not set or the API call fails.
 */
export async function explain(
  errorType: ErrorType,
  logs: string[],
  network: string,
  attempts: number
): Promise<AIExplanation> {
  if (!process.env.GROQ_API_KEY?.trim()) {
    return noKeyFallback(errorType);
  }

  const userMessage = buildUserMessage(errorType, logs, network, attempts);

  try {
    const client = getClient();

    const response = await client.chat.completions.create({
      model: MODEL,
      temperature: 0.1,
      max_tokens: 512,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: userMessage },
      ],
    });

    const raw = response.choices[0]?.message?.content?.trim() ?? "{}";
    const parsed = JSON.parse(raw);

    return {
      explanation: String(parsed.explanation ?? ""),
      fixSuggestion: String(parsed.fixSuggestion ?? ""),
      confidenceScore: clamp(Number(parsed.confidenceScore ?? 0.5)),
    };
  } catch {
    return apiFallback(errorType);
  }
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function buildUserMessage(
  errorType: ErrorType,
  logs: string[],
  network: string,
  attempts: number
): string {
  const logsBlock =
    logs.length > 0 ? logs.join("\n") : "(no simulation logs returned)";

  return `Analyze this failed Solana transaction and diagnose the root cause.

Error Type : ${errorType}
Network    : ${network}
Attempts   : ${attempts}

Simulation Logs:
\`\`\`
${logsBlock}
\`\`\``;
}

function noKeyFallback(errorType: ErrorType): AIExplanation {
  return {
    explanation: `Transaction failed with error: ${errorType}. Set the GROQ_API_KEY environment variable to enable AI-powered diagnostics.`,
    fixSuggestion: "Add GROQ_API_KEY to your .env file. Get a free key at console.groq.com.",
    confidenceScore: 0,
  };
}

function apiFallback(errorType: ErrorType): AIExplanation {
  return {
    explanation: `Transaction failed with error: ${errorType}. AI analysis is temporarily unavailable.`,
    fixSuggestion: "Inspect the simulation logs in the error object for program-specific error codes.",
    confidenceScore: 0.1,
  };
}

function clamp(n: number): number {
  return Math.min(1, Math.max(0, n));
}
