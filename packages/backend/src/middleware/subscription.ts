import type { MiddlewareHandler } from "hono"
import { sql, type Subscription } from "@/lib/db"

declare module "hono" {
  interface ContextVariableMap {
    sub: Subscription
  }
}

/**
 * Fetches the user's subscription record and attaches it to the context.
 * If no record exists (e.g. they registered before the gateway existed and
 * missed the migration, or it's a fresh user), it creates a default 'free'
 * subscription for them.
 * 
 * Rejects if the subscription status is 'suspended'.
 */
export const requireSubscription = (): MiddlewareHandler => async (c, next) => {
  const user = c.var.user
  if (!user || !user.sub) {
    return c.json({ error: "unauthorized" }, 401)
  }

  try {
    let rows = await sql<Subscription[]>`
      SELECT * FROM subscriptions WHERE user_id = ${user.sub}
    `
    
    if (rows.length === 0) {
      // Lazy initialization for new users or un-migrated users
      rows = await sql<Subscription[]>`
        INSERT INTO subscriptions (user_id, tier, status, token_budget_monthly)
        VALUES (${user.sub}, 'free', 'active', 50000)
        RETURNING *
      `
    }

    const sub = rows[0]
    
    if (sub.status === "suspended") {
      return c.json({ error: "account suspended" }, 403)
    }

    c.set("sub", sub)
    return next()
  } catch (err) {
    console.error("[subscription] pg error:", err)
    // Fail closed
    return c.json({ error: "internal server error (subscription check)" }, 500)
  }
}
