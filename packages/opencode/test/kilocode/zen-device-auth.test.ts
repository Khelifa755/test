import { describe, test, expect, beforeEach, afterEach } from "bun:test"
import { loadZenCredentials, saveZenCredentials, clearZenCredentials, resolveApiKey } from "../../src/kilocode/zen-gateway"

describe("zen device auth credentials storage", () => {
  beforeEach(async () => {
    delete process.env.ZEN_API_KEY
    await clearZenCredentials()
  })

  afterEach(async () => {
    delete process.env.ZEN_API_KEY
    await clearZenCredentials()
  })

  test("save and load credentials", async () => {
    const creds = { apiKey: "zen_test_12345", email: "user@example.com" }
    await saveZenCredentials(creds)

    const loaded = await loadZenCredentials()
    expect(loaded).not.toBeNull()
    expect(loaded?.apiKey).toBe("zen_test_12345")
    expect(loaded?.email).toBe("user@example.com")
  })

  test("clear credentials", async () => {
    await saveZenCredentials({ apiKey: "zen_test_12345", email: "user@example.com" })
    await clearZenCredentials()

    const loaded = await loadZenCredentials()
    expect(loaded).toBeNull()
  })

  test("resolveApiKey prefers file credentials", async () => {
    await saveZenCredentials({ apiKey: "zen_file_key", email: "user@example.com" })
    process.env.ZEN_API_KEY = "zen_env_key"

    const resolved = await resolveApiKey()
    expect(resolved).toBe("zen_file_key")
  })

  test("resolveApiKey falls back to env var when no file exists", async () => {
    process.env.ZEN_API_KEY = "zen_env_key"

    const resolved = await resolveApiKey()
    expect(resolved).toBe("zen_env_key")
  })
})
