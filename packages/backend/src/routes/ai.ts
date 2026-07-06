import { Hono } from "hono"
import { z } from "zod"
import { createHash } from "node:crypto"
import { sql } from "@/lib/db"
import { env } from "@/lib/env"
import { requireAuth } from "@/middleware/auth"
import { pgRateLimit } from "@/middleware/pg-rate-limit"
import { requireSubscription } from "@/middleware/subscription"
import { estimateRequestTokens } from "@/lib/tokens"
import { resolveModel } from "@/lib/models"
import { calcCost } from "@/lib/pricing"
import { streamSSE } from "hono/streaming"

export const ai = new Hono()

const completeSchema = z.object({
  prompt: z.string().min(1),
  context: z.string().optional(),
  mode: z.enum(["code", "chat"]).default("chat"),
  stream: z.boolean().default(true),
})

function sha256(input: string): string {
  return createHash("sha256").update(input).digest("hex")
}

// 1. Auth (existing JWT via requireAuth)
// 2. Rate limit (10 requests per minute via pgRateLimit)
// 3. Subscription (requireSubscription ensures valid active tier)
ai.post("/complete", requireAuth(), pgRateLimit(10, 60_000), requireSubscription(), async (c) => {
  const user = c.var.user
  const sub = c.var.sub
  const ip =
    c.req.header("cf-connecting-ip") ??
    c.req.header("x-forwarded-for")?.split(",")[0]?.trim() ??
    "unknown"

  const body = await c.req.json().catch(() => null)
  const parsed = completeSchema.safeParse(body)
  if (!parsed.success) {
    return c.json({ error: "invalid payload", details: parsed.error.flatten() }, 400)
  }
  const { prompt, context, mode, stream } = parsed.data

  // Model Routing
  const { primaryModel, fallbackModel, maxInputTokens, maxOutputTokens } = resolveModel(sub.tier)
  
  // Pre-check (Budget and token limits)
  const { inputTokens: estInput, totalEstimate: estTotal } = estimateRequestTokens({
    prompt,
    context,
    maxOutputTokens,
  })

  if (estInput > maxInputTokens) {
    await recordReject(user.sub, user.device_id, ip, primaryModel, "token_cap_input")
    return c.json({ error: "input tokens exceed hard cap for tier", max: maxInputTokens }, 400)
  }

  // Get current month usage to check remaining budget
  const monthStart = new Date()
  monthStart.setUTCDate(1)
  monthStart.setUTCHours(0, 0, 0, 0)
  
  let currentUsage = 0
  try {
    const usageRows = await sql`
      SELECT total_input_tokens + total_output_tokens + total_cached_tokens as total_tokens
      FROM monthly_usage
      WHERE user_id = ${user.sub} AND month = ${monthStart}
    `
    if (usageRows.length > 0) {
      currentUsage = Number(usageRows[0].total_tokens)
    }
  } catch (err) {
    console.error("[ai] failed to read monthly usage:", err)
    return c.json({ error: "internal server error" }, 500)
  }

  if (currentUsage + estTotal > sub.token_budget_monthly) {
    await recordReject(user.sub, user.device_id, ip, primaryModel, "quota_exceeded")
    return c.json({ error: "monthly token quota exceeded" }, 402)
  }

  // Semantic Cache Check
  const normalizedInput = `${primaryModel}|${prompt.trim()}|${(context ?? "").trim()}`
  const promptHash = sha256(normalizedInput)

  try {
    const cacheRows = await sql`
      SELECT id, response_text, usage_json 
      FROM response_cache 
      WHERE prompt_hash = ${promptHash} AND expires_at > now()
    `
    if (cacheRows.length > 0) {
      const cacheHit = cacheRows[0]
      // Run async updates in background, don't block response
      c.executionCtx.waitUntil(
        (async () => {
          await sql`UPDATE response_cache SET hit_count = hit_count + 1 WHERE id = ${cacheHit.id}`
          const parsedUsage = typeof cacheHit.usage_json === 'string' ? JSON.parse(cacheHit.usage_json) : cacheHit.usage_json
          await recordSuccessAndCharge(
            user.sub, user.device_id, ip, primaryModel, promptHash,
            parsedUsage.prompt_tokens, parsedUsage.completion_tokens, parsedUsage.prompt_tokens, // all input is cached
            true
          )
        })()
      )

      if (stream) {
        return streamSSE(c, async (stream) => {
          await stream.writeSSE({ data: JSON.stringify({ choices: [{ delta: { content: cacheHit.response_text } }] }) })
          await stream.writeSSE({
            event: "usage",
            data: JSON.stringify({ ...cacheHit.usage_json, from_cache: true }),
          })
          await stream.writeSSE({ data: "[DONE]" })
        })
      } else {
        return c.json({ choices: [{ message: { content: cacheHit.response_text } }], usage: { ...cacheHit.usage_json, from_cache: true } })
      }
    }
  } catch (err) {
    console.error("[ai] cache read error, proceeding without cache:", err)
  }

  // Upstream call wrapper
  async function callOpenRouter(modelName: string) {
    const messages = []
    if (context) {
      messages.push({ role: "system", content: `Context:\n${context}` })
    }
    messages.push({ role: "user", content: prompt })

    return fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${env.OPENROUTER_API_KEY}`,
        "Content-Type": "application/json",
        "HTTP-Referer": "https://kilo.ai",
        "X-Title": "TunisCode",
      },
      body: JSON.stringify({
        model: modelName,
        messages,
        stream,
        max_tokens: maxOutputTokens,
      }),
    })
  }

  let upstreamResponse: Response
  let usingModel = primaryModel
  try {
    upstreamResponse = await callOpenRouter(primaryModel)
    if (!upstreamResponse.ok) {
      console.warn(`[ai] primary model ${primaryModel} failed (${upstreamResponse.status}), trying fallback ${fallbackModel}`)
      upstreamResponse = await callOpenRouter(fallbackModel)
      usingModel = fallbackModel
      if (!upstreamResponse.ok) {
        throw new Error(`Fallback failed with status ${upstreamResponse.status}`)
      }
    }
  } catch (err) {
    console.error("[ai] upstream request failed:", err)
    await recordReject(user.sub, user.device_id, ip, primaryModel, "openrouter_error")
    return c.json({ error: "upstream AI provider failed" }, 502)
  }

  if (!stream) {
    // Non-streaming response handling
    const data = await upstreamResponse.json()
    const usage = data.usage || { prompt_tokens: 0, completion_tokens: 0 }
    const cachedTokens = usage.prompt_tokens_details?.cached_tokens || 0
    const content = data.choices?.[0]?.message?.content || ""

    c.executionCtx.waitUntil(
      recordSuccessAndCharge(
        user.sub, user.device_id, ip, usingModel, promptHash,
        usage.prompt_tokens, usage.completion_tokens, cachedTokens, false, content
      )
    )
    return c.json(data)
  }

  // Streaming response handling
  return streamSSE(c, async (streamWriter) => {
    if (!upstreamResponse.body) {
      return
    }

    const reader = upstreamResponse.body.getReader()
    const decoder = new TextDecoder()
    let fullContent = ""
    let finalUsage: any = null
    let aborted = false

    try {
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        
        const chunk = decoder.decode(value, { stream: true })
        const lines = chunk.split('\n').filter(line => line.trim() !== '')
        
        for (const line of lines) {
          if (!line.startsWith('data: ')) continue
          const dataStr = line.slice(6)
          
          if (dataStr === '[DONE]') {
            await streamWriter.writeSSE({ data: '[DONE]' })
            continue
          }

          try {
            const parsed = JSON.parse(dataStr)
            
            // Extract content for caching
            if (parsed.choices?.[0]?.delta?.content) {
              fullContent += parsed.choices[0].delta.content
            }
            
            // OpenRouter sends usage in the last chunk or as a separate chunk
            if (parsed.usage) {
              finalUsage = parsed.usage
            }

            await streamWriter.writeSSE({ data: dataStr })
          } catch (e) {
            console.error("[ai] failed to parse SSE chunk:", dataStr)
          }
        }
      }
    } catch (err) {
      console.error("[ai] stream read error:", err)
      aborted = true
    } finally {
      reader.releaseLock()
    }

    if (!aborted && finalUsage) {
      const cachedTokens = finalUsage.prompt_tokens_details?.cached_tokens || 0
      
      // Send usage metadata to CLI
      await streamWriter.writeSSE({
        event: "usage",
        data: JSON.stringify({ ...finalUsage, from_cache: false }),
      })

      // Charge asynchronously
      c.executionCtx.waitUntil(
        recordSuccessAndCharge(
          user.sub, user.device_id, ip, usingModel, promptHash,
          finalUsage.prompt_tokens, finalUsage.completion_tokens, cachedTokens, false, fullContent
        )
      )
    } else if (!aborted) {
      // If stream finished but no usage was sent, we have to estimate it to charge.
      // OpenRouter can sometimes do this if the stream fails ungracefully.
      console.warn("[ai] stream finished but no usage object received. Charging estimate.")
      const outputTokens = estimateRequestTokens({ prompt: fullContent, maxOutputTokens: 0 }).inputTokens
      
      c.executionCtx.waitUntil(
        recordSuccessAndCharge(
          user.sub, user.device_id, ip, usingModel, promptHash,
          estInput, outputTokens, 0, false
        )
      )
    } else {
      // Stream aborted, we log failure
      c.executionCtx.waitUntil(
        recordReject(user.sub, user.device_id, ip, usingModel, "stream_aborted")
      )
    }
  })
})

// --- Ledger & Quota Helpers ---

async function recordReject(
  userId: string,
  deviceId: string,
  ip: string,
  model: string,
  reason: string
) {
  try {
    await sql`
      INSERT INTO ai_requests (user_id, device_id, ip, model, status, reject_reason)
      VALUES (${userId}, ${deviceId}, ${ip}, ${model}, 'rejected', ${reason})
    `
  } catch (err) {
    console.error("[ai] failed to log rejected request:", err)
  }
}

async function recordSuccessAndCharge(
  userId: string,
  deviceId: string,
  ip: string,
  model: string,
  promptHash: string,
  inputTokens: number,
  outputTokens: number,
  cachedTokens: number,
  fromCache: boolean,
  fullContent?: string // passed if we want to cache the result
) {
  try {
    const costUsd = calcCost(model, {
      prompt_tokens: inputTokens,
      completion_tokens: outputTokens,
      cached_tokens: cachedTokens,
    })

    // 1. Write immutable ledger
    await sql`
      INSERT INTO ai_requests (
        user_id, device_id, ip, model, prompt_hash, 
        input_tokens, output_tokens, cached_tokens, cost_usd, 
        status, from_cache
      ) VALUES (
        ${userId}, ${deviceId}, ${ip}, ${model}, ${promptHash},
        ${inputTokens}, ${outputTokens}, ${cachedTokens}, ${costUsd},
        'success', ${fromCache}
      )
    `

    // 2. Update monthly usage
    const monthStart = new Date()
    monthStart.setUTCDate(1)
    monthStart.setUTCHours(0, 0, 0, 0)

    await sql`
      INSERT INTO monthly_usage (
        user_id, month, total_input_tokens, total_output_tokens, 
        total_cached_tokens, total_cost_usd, request_count
      ) VALUES (
        ${userId}, ${monthStart}, ${inputTokens}, ${outputTokens},
        ${cachedTokens}, ${costUsd}, 1
      )
      ON CONFLICT (user_id, month) DO UPDATE SET
        total_input_tokens = monthly_usage.total_input_tokens + EXCLUDED.total_input_tokens,
        total_output_tokens = monthly_usage.total_output_tokens + EXCLUDED.total_output_tokens,
        total_cached_tokens = monthly_usage.total_cached_tokens + EXCLUDED.total_cached_tokens,
        total_cost_usd = monthly_usage.total_cost_usd + EXCLUDED.total_cost_usd,
        request_count = monthly_usage.request_count + 1
    `

    // 3. Cache the response for 24h if it was a fresh hit
    if (!fromCache && fullContent) {
      const usageJson = JSON.stringify({ prompt_tokens: inputTokens, completion_tokens: outputTokens, cost_usd: costUsd })
      await sql`
        INSERT INTO response_cache (prompt_hash, model, response_text, usage_json, expires_at)
        VALUES (
          ${promptHash}, ${model}, ${fullContent}, ${usageJson}::jsonb, now() + interval '24 hours'
        )
        ON CONFLICT (prompt_hash) DO NOTHING
      `
    }
  } catch (err) {
    console.error("[ai] failed to charge request:", err)
  }
}
