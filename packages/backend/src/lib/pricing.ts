/**
 * Static pricing table ($ per 1M tokens) keyed by OpenRouter model ID.
 * All amounts are in USD.
 */

export type ModelPricing = {
  inputUsdPer1M: number
  outputUsdPer1M: number
  cacheReadUsdPer1M: number  // Discounted rate for cached input tokens
  cacheWriteUsdPer1M: number // Sometimes identical to input, sometimes premium
}

export const PRICING_TABLE: Record<string, ModelPricing> = {
  // DeepSeek Chat (V3)
  "deepseek/deepseek-chat": {
    inputUsdPer1M: 0.14,
    outputUsdPer1M: 0.28,
    cacheReadUsdPer1M: 0.014, // 90% discount on cache hits
    cacheWriteUsdPer1M: 0.14,
  },
  // Qwen 2.5 Coder 32B (OpenRouter pricing example, adjust as needed)
  "qwen/qwen-2.5-coder-32b-instruct": {
    inputUsdPer1M: 0.08,
    outputUsdPer1M: 0.16,
    cacheReadUsdPer1M: 0.008,
    cacheWriteUsdPer1M: 0.08,
  },
  // MiniMax m3:cloud (Premium/Agentic model)
  "minimax/minimax-m3:cloud": {
    inputUsdPer1M: 0.80,
    outputUsdPer1M: 1.60,
    cacheReadUsdPer1M: 0.08,
    cacheWriteUsdPer1M: 0.80,
  },
  // Default fallback if missing (priced safely high to avoid under-billing)
  "default": {
    inputUsdPer1M: 1.00,
    outputUsdPer1M: 2.00,
    cacheReadUsdPer1M: 0.50,
    cacheWriteUsdPer1M: 1.00,
  },
}

/**
 * Compute the cost of a request based on actual token usage returned by OpenRouter.
 * Returns the cost in USD.
 */
export function calcCost(
  model: string,
  usage: {
    prompt_tokens: number
    completion_tokens: number
    // OpenRouter returns cached tokens differently depending on the provider,
    // usually something like `prompt_tokens_details.cached_tokens`. We expect
    // the caller to parse that out into a flat `cached_tokens` integer.
    cached_tokens: number
  },
): number {
  const p = PRICING_TABLE[model] ?? PRICING_TABLE["default"]

  const outputCost = (usage.completion_tokens / 1_000_000) * p.outputUsdPer1M

  // If there are cached tokens, they are a subset of the prompt tokens.
  // We pay the discounted rate for them, and full rate for the rest.
  const cachedInput = usage.cached_tokens
  const freshInput = Math.max(0, usage.prompt_tokens - cachedInput)

  const freshCost = (freshInput / 1_000_000) * p.inputUsdPer1M
  const cacheCost = (cachedInput / 1_000_000) * p.cacheReadUsdPer1M

  return freshCost + cacheCost + outputCost
}
