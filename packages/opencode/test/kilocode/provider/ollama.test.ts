import { describe, expect, test } from "bun:test"
import { discoverOllamaModels, OLLAMA_KNOWN_MODELS } from "../../../src/kilocode/provider/ollama"

describe("ollama provider models", () => {
  test("includes minimax-m3:cloud in known models and discovery", async () => {
    expect(OLLAMA_KNOWN_MODELS).toContain("minimax-m3:cloud")

    // Call discovery with an unreachable base URL so it uses seeded known models
    const models = await discoverOllamaModels("http://127.0.0.1:0")
    expect(models["minimax-m3:cloud"]).toBeDefined()
    expect(String(models["minimax-m3:cloud"].id)).toBe("minimax-m3:cloud")
    expect(String(models["minimax-m3:cloud"].providerID)).toBe("ollama")
  })
})
