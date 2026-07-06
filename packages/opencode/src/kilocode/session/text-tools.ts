// kilocode_change - new file

import type { Provider } from "@/provider/provider"
import type { MessageV2 } from "@/session/message-v2"
import { isRecord } from "@/util/record"
import * as Log from "@opencode-ai/core/util/log"
import { ulid } from "ulid"
import type { Tool as AITool } from "ai"
import { Effect } from "effect"

const log = Log.create({ service: "session.text-tools" })

export type EmbeddedCall = {
  name: string
  input: Record<string, unknown>
}

export type EmbeddedHandlers = {
  ensureToolCall: (input: { id: string; name: string }) => Effect.Effect<{ call: unknown; part: MessageV2.ToolPart }>
  updateToolCall: (
    id: string,
    update: (part: MessageV2.ToolPart) => MessageV2.ToolPart,
  ) => Effect.Effect<MessageV2.ToolPart | undefined>
  completeToolCall: (
    id: string,
    output: { title: string; metadata: Record<string, unknown>; output: string; attachments?: MessageV2.FilePart[] },
  ) => Effect.Effect<void>
  failToolCall: (id: string, error: unknown) => Effect.Effect<boolean>
}

export function usesEmbeddedTools(model: Pick<Provider.Model, "providerID" | "api">) {
  if (model.providerID === "ollama") return true
  return model.api.npm === "@ai-sdk/openai-compatible"
}

export function logRaw(model: Pick<Provider.Model, "providerID" | "id">, text: string) {
  if (!text.trim()) return
  log.info("ollama raw assistant text before parse", {
    providerID: model.providerID,
    modelID: model.id,
    text,
  })
}

function parseJsonAt(text: string, start: number) {
  if (text[start] !== "{") return undefined
  let depth = 0
  let quote = false
  let escape = false
  for (let i = start; i < text.length; i++) {
    const ch = text[i]
    if (quote) {
      if (escape) escape = false
      else if (ch === "\\") escape = true
      else if (ch === '"') quote = false
      continue
    }
    if (ch === '"') {
      quote = true
      continue
    }
    if (ch === "{") depth++
    if (ch === "}") {
      depth--
      if (depth === 0) {
        const slice = text.slice(start, i + 1)
        try {
          return { value: JSON.parse(slice) as unknown, end: i + 1, start }
        } catch {
          return undefined
        }
      }
    }
  }
  return undefined
}

function normalizeCall(raw: unknown): EmbeddedCall | undefined {
  if (!isRecord(raw)) return undefined
  const name =
    typeof raw.name === "string"
      ? raw.name
      : typeof raw.tool === "string"
        ? raw.tool
        : typeof raw.function === "string"
          ? raw.function
          : undefined
  if (!name) return undefined
  const input = isRecord(raw.arguments)
    ? raw.arguments
    : isRecord(raw.input)
      ? raw.input
      : isRecord(raw.parameters)
        ? raw.parameters
        : {}
  return { name, input }
}

function resolveTool(tools: Record<string, AITool>, name: string) {
  if (tools[name]) return { key: name, tool: tools[name] }
  const lower = name.toLowerCase()
  const key = Object.keys(tools).find((item) => item.toLowerCase() === lower)
  if (!key) return undefined
  return { key, tool: tools[key] }
}

export function parseEmbedded(text: string) {
  const calls: EmbeddedCall[] = []
  const ranges: Array<{ start: number; end: number }> = []
  let i = 0
  while (i < text.length) {
    const tail = text.slice(i)
    const prefix = tail.match(/^json\s*(?=\{)/i)
    const start = i + (prefix ? prefix[0].length : 0)
    if (text[start] !== "{") {
      i++
      continue
    }
    const parsed = parseJsonAt(text, start)
    if (!parsed) {
      i++
      continue
    }
    const call = normalizeCall(parsed.value)
    if (call) {
      calls.push(call)
      ranges.push({ start: start - (prefix ? prefix[0].length : 0), end: parsed.end })
      i = parsed.end
      continue
    }
    i++
  }

  if (!ranges.length) return { clean: text, calls }

  let clean = ""
  let cursor = 0
  for (const range of ranges.sort((a, b) => a.start - b.start)) {
    clean += text.slice(cursor, range.start)
    cursor = range.end
  }
  clean += text.slice(cursor)
  return { clean: clean.replace(/\n{3,}/g, "\n\n").trim(), calls }
}

export const runEmbedded = Effect.fn("KiloSessionTextTools.runEmbedded")(function* (input: {
  calls: EmbeddedCall[]
  tools: Record<string, AITool>
  abort: AbortSignal
  handlers: EmbeddedHandlers
}) {
  for (const call of input.calls) {
    const match = resolveTool(input.tools, call.name)
    const id = ulid()
    if (!match?.tool.execute) {
      yield* input.handlers.ensureToolCall({ id, name: call.name })
      yield* input.handlers.failToolCall(id, new Error(`Unknown tool: ${call.name}`))
      continue
    }

    yield* input.handlers.ensureToolCall({ id, name: match.key })
    yield* input.handlers.updateToolCall(id, (part) => ({
      ...part,
      tool: match.key,
      state:
        part.state.status === "running"
          ? { ...part.state, input: call.input }
          : { status: "running", input: call.input, time: { start: Date.now() } },
    }))

    const result = yield* Effect.tryPromise({
      try: () =>
        match.tool.execute!(call.input, {
          toolCallId: id,
          abortSignal: input.abort,
          messages: [],
        }),
      catch: (err) => err,
    }).pipe(
      Effect.catch((err) =>
        Effect.gen(function* () {
          yield* input.handlers.failToolCall(id, err)
          return undefined
        }),
      ),
    )
    if (!result) continue

    const output =
      typeof result === "string"
        ? { title: match.key, metadata: {}, output: result }
        : isRecord(result)
          ? {
              title: typeof result.title === "string" ? result.title : match.key,
              metadata: isRecord(result.metadata) ? result.metadata : {},
              output: typeof result.output === "string" ? result.output : JSON.stringify(result),
              attachments: Array.isArray(result.attachments)
                ? (result.attachments as MessageV2.FilePart[])
                : undefined,
            }
          : { title: match.key, metadata: {}, output: JSON.stringify(result) }

    yield* input.handlers.completeToolCall(id, output)
  }
})
