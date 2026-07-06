import type { MiddlewareHandler } from "hono"
import { sql } from "@/lib/db"

/**
 * Postgres-backed sliding-window rate limiter.
 * Limits by `user_id` (from the JWT) and `ip`.
 * 
 * Uses a tumbling window truncated to the current minute.
 * If the user exceeds the `limit` within that window, they get a 429.
 */
export const pgRateLimit = (limit: number, windowMs: number): MiddlewareHandler => async (c, next) => {
  const user = c.var.user
  // Fail closed if we somehow get here without auth
  if (!user || !user.sub) {
    return c.json({ error: "unauthorized" }, 401)
  }

  const ip =
    c.req.header("cf-connecting-ip") ??
    c.req.header("x-forwarded-for")?.split(",")[0]?.trim() ??
    "unknown"

  // Truncate to the current tumbling window (e.g., current minute)
  const windowStart = new Date(Math.floor(Date.now() / windowMs) * windowMs)

  try {
    const updated = await sql`
      INSERT INTO rate_limit_windows (user_id, ip, window_start, count)
      VALUES (${user.sub}, ${ip}, ${windowStart}, 1)
      ON CONFLICT (user_id, ip, window_start)
      DO UPDATE SET count = rate_limit_windows.count + 1
      RETURNING count
    `
    const currentCount = updated[0].count as number

    if (currentCount > limit) {
      c.header("Retry-After", String(Math.ceil(windowMs / 1000)))
      return c.json({ error: "too many requests" }, 429)
    }

    return next()
  } catch (err) {
    console.error("[rate-limit] pg error:", err)
    // Fail closed
    return c.json({ error: "internal server error (rate limiter)" }, 500)
  }
}
