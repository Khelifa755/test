import postgres from "postgres"
import { env } from "./env"

export const sql = postgres(env.DATABASE_URL, {
  max: 10,
  idle_timeout: 30,
  prepare: false,
})

export type User = {
  id: string
  email: string
  password_hash: string
  tier: "free" | "paid"
  grace_until: Date | null
  created_at: Date
}

export type Device = {
  id: string
  user_id: string
  device_id: string
  label: string | null
  last_seen: Date
  revoked: boolean
}

export type RefreshToken = {
  id: string
  user_id: string
  token_hash: string
  family: string
  revoked: boolean
  created_at: Date
}

export type Subscription = {
  id: string
  user_id: string
  tier: "free" | "40dt" | "80dt"
  status: "active" | "suspended"
  token_budget_monthly: number
  started_at: Date
  renewed_at: Date | null
}

export type AiRequest = {
  id: string
  user_id: string
  device_id: string | null
  ip: string | null
  model: string
  prompt_hash: string | null
  input_tokens: number
  output_tokens: number
  cached_tokens: number
  cost_usd: string
  latency_ms: number | null
  status: "success" | "failure" | "rejected"
  reject_reason: string | null
  from_cache: boolean
  created_at: Date
}

export type MonthlyUsage = {
  user_id: string
  month: Date
  total_input_tokens: string
  total_output_tokens: string
  total_cached_tokens: string
  total_cost_usd: string
  request_count: number
}

export type ResponseCache = {
  id: string
  prompt_hash: string
  model: string
  response_text: string
  usage_json: any
  hit_count: number
  created_at: Date
  expires_at: Date
}

export type RateLimitWindow = {
  user_id: string
  ip: string
  window_start: Date
  count: number
}
