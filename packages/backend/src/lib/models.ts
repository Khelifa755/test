/**
 * Model routing logic and hard caps based on subscription tier.
 */

export type Tier = "free" | "40dt" | "80dt"

export type RoutingResult = {
  primaryModel: string
  fallbackModel: string
  maxInputTokens: number
  maxOutputTokens: number
}

/**
 * Given a user's tier, return the appropriate models to route to and the hard caps
 * for a single request.
 */
export function resolveModel(tier: Tier): RoutingResult {
  switch (tier) {
    case "80dt":
      return {
        primaryModel: "minimax/minimax-m3:cloud",
        fallbackModel: "qwen/qwen-2.5-coder-32b-instruct",
        maxInputTokens: 16384,
        maxOutputTokens: 8192,
      }
    case "40dt":
      return {
        primaryModel: "qwen/qwen-2.5-coder-32b-instruct",
        fallbackModel: "deepseek/deepseek-chat",
        maxInputTokens: 8192,
        maxOutputTokens: 4096,
      }
    case "free":
    default:
      return {
        primaryModel: "deepseek/deepseek-chat",
        fallbackModel: "qwen/qwen-2.5-coder-32b-instruct",
        maxInputTokens: 4096,
        maxOutputTokens: 2048,
      }
  }
}
