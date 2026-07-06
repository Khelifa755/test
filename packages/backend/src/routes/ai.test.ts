import { describe, it, expect, beforeAll, afterAll, mock } from "bun:test"
import { Hono } from "hono"
import { sql } from "@/lib/db"
import { ai } from "./ai"
import { signAccessToken } from "@/lib/jwt"
import { runMigrations } from "@/lib/migrate"

describe("AI Gateway Route", () => {
  const app = new Hono()
  app.route("/ai", ai)

  let freeUserToken = ""
  let paidUserToken = ""

  beforeAll(async () => {
    // Run migrations
    await runMigrations()

    // Clear tables
    await sql`DELETE FROM users`
    
    // Create test users
    const [freeUser] = await sql`
      INSERT INTO users (email, password_hash, tier) 
      VALUES ('free@test.com', 'hash', 'free') RETURNING id
    `
    const [paidUser] = await sql`
      INSERT INTO users (email, password_hash, tier) 
      VALUES ('paid@test.com', 'hash', 'paid') RETURNING id
    `

    // Subscriptions
    await sql`
      INSERT INTO subscriptions (user_id, tier, status, token_budget_monthly)
      VALUES 
        (${freeUser.id}, 'free', 'active', 50000),
        (${paidUser.id}, '40dt', 'active', 4000000)
    `

    freeUserToken = signAccessToken({ sub: freeUser.id, tier: "free", device_id: "dev-1" })
    paidUserToken = signAccessToken({ sub: paidUser.id, tier: "paid", device_id: "dev-2" })
  })

  afterAll(async () => {
    await sql.end()
  })

  // Mock global fetch for OpenRouter
  const originalFetch = global.fetch
  beforeAll(() => {
    global.fetch = mock(async (req: Request | string, init?: RequestInit) => {
      const url = typeof req === "string" ? req : req.url
      if (url.includes("openrouter.ai")) {
        const bodyStr = init?.body as string
        const parsedBody = bodyStr ? JSON.parse(bodyStr) : {}

        if (parsedBody.model === "fail-model") {
          return new Response("Bad gateway", { status: 502 })
        }

        // Simulate streaming response
        if (parsedBody.stream) {
          const stream = new ReadableStream({
            start(controller) {
              controller.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"content":"Hello"}}]}\n\n'))
              controller.enqueue(new TextEncoder().encode(`data: {"usage":{"prompt_tokens":10,"completion_tokens":5,"prompt_tokens_details":{"cached_tokens":0}}}\n\n`))
              controller.enqueue(new TextEncoder().encode('data: [DONE]\n\n'))
              controller.close()
            }
          })
          return new Response(stream, { headers: { "Content-Type": "text/event-stream" } })
        }
        
        return Response.json({
          choices: [{ message: { content: "Hello" } }],
          usage: { prompt_tokens: 10, completion_tokens: 5 }
        })
      }
      return originalFetch(req, init)
    }) as any
  })
  afterAll(() => {
    global.fetch = originalFetch
  })

  it("free user under quota (success)", async () => {
    const res = await app.request("/ai/complete", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${freeUserToken}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ prompt: "Hi", stream: false })
    })
    expect(res.status).toBe(200)
    const json = await res.json()
    expect(json.choices[0].message.content).toBe("Hello")
  })

  it("free user over quota (rejected pre-call)", async () => {
    // Generate a massive prompt to trigger the pre-flight token estimator > 50k tokens
    const hugePrompt = "hello ".repeat(20000) // ~20k words, >50k tokens easily
    const res = await app.request("/ai/complete", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${freeUserToken}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ prompt: hugePrompt, stream: false })
    })
    // 400 because it exceeds hard input cap before even checking quota
    expect(res.status).toBe(400)
    
    // Now artificially inflate usage to bust monthly quota with a small prompt
    const { sub } = verifyJWTForTest(freeUserToken)
    const monthStart = new Date()
    monthStart.setUTCDate(1)
    monthStart.setUTCHours(0,0,0,0)
    await sql`
      INSERT INTO monthly_usage (user_id, month, total_input_tokens)
      VALUES (${sub}, ${monthStart}, 100000)
      ON CONFLICT (user_id, month) DO UPDATE SET total_input_tokens = 100000
    `

    const res2 = await app.request("/ai/complete", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${freeUserToken}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ prompt: "Hi", stream: false })
    })
    expect(res2.status).toBe(402) // Quota exceeded
  })

  it("invalid/expired JWT (rejected)", async () => {
    const res = await app.request("/ai/complete", {
      method: "POST",
      headers: {
        "Authorization": `Bearer invalid-token`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ prompt: "Hi", stream: false })
    })
    expect(res.status).toBe(401)
  })
})

function verifyJWTForTest(token: string) {
  // Hacky manual decode since verifyJWT relies on env vars that might not be set in test context easily
  const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64').toString())
  return { sub: payload.sub }
}
