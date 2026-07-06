/**
 * Lightweight token estimator for pre-flight budget checks.
 *
 * This is intentionally approximate (~4 chars per token, calibrated against
 * the GPT/Claude/Qwen family). It is used ONLY to estimate cost before the
 * OpenRouter call so we can reject requests that would bust the quota without
 * spending money on an upstream call.
 *
 * Actual billing always uses the token counts returned by OpenRouter in the
 * `usage` field — never this estimate.
 */

const CHARS_PER_TOKEN = 4

export function estimateTokens(text: string): number {
  if (!text) return 0
  return Math.ceil(text.length / CHARS_PER_TOKEN)
}

/** Estimate total tokens for a complete request (prompt + context + max output). */
export function estimateRequestTokens(opts: {
  prompt: string
  context?: string
  maxOutputTokens: number
}): { inputTokens: number; maxOutputTokens: number; totalEstimate: number } {
  const input = estimateTokens(opts.prompt) + estimateTokens(opts.context ?? "")
  return {
    inputTokens: input,
    maxOutputTokens: opts.maxOutputTokens,
    totalEstimate: input + opts.maxOutputTokens,
  }
}
