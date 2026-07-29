import { describe, test, expect, beforeEach, afterEach } from "bun:test"
import { loadZenCredentials, clearZenCredentials } from "../../src/kilocode/zen-gateway"

describe("zen device authorization polling flow", () => {
  beforeEach(async () => {
    delete process.env.ZEN_API_KEY
    await clearZenCredentials()
  })

  afterEach(async () => {
    delete process.env.ZEN_API_KEY
    await clearZenCredentials()
  })

  test("device flow status transitions: pending -> approved", async () => {
    let polls = 0
    const mockGateway = Bun.serve({
      port: 0,
      fetch(req) {
        const url = new URL(req.url)
        if (url.pathname === "/auth/device/start" && req.method === "POST") {
          return Response.json({
            device_code: "dev_code_123",
            verification_url: `${url.origin}/device?code=dev_code_123`,
            expires_in: 10,
            poll_interval: 1,
          })
        }
        if (url.pathname === "/auth/device/poll") {
          polls++
          if (polls < 2) {
            return Response.json({ status: "pending" })
          }
          return Response.json({
            status: "approved",
            api_key: "zen_approved_key_999",
            email: "test@zen.dev",
          })
        }
        return new Response("Not Found", { status: 404 })
      },
    })

    try {
      const startRes = await fetch(`${mockGateway.url}auth/device/start`, { method: "POST" })
      const startData = await startRes.json()
      expect(startData.device_code).toBe("dev_code_123")
      expect(startData.verification_url).toContain("/device?code=dev_code_123")

      // First poll -> pending
      const poll1 = await (await fetch(`${mockGateway.url}auth/device/poll?code=${startData.device_code}`)).json()
      expect(poll1.status).toBe("pending")

      // Second poll -> approved
      const poll2 = await (await fetch(`${mockGateway.url}auth/device/poll?code=${startData.device_code}`)).json()
      expect(poll2.status).toBe("approved")
      expect(poll2.api_key).toBe("zen_approved_key_999")
      expect(poll2.email).toBe("test@zen.dev")
    } finally {
      mockGateway.stop()
    }
  })

  test("device flow status handling: expired", async () => {
    const mockGateway = Bun.serve({
      port: 0,
      fetch(req) {
        const url = new URL(req.url)
        if (url.pathname === "/auth/device/poll") {
          return Response.json({ status: "expired" })
        }
        return new Response("Not Found", { status: 404 })
      },
    })

    try {
      const poll = await (await fetch(`${mockGateway.url}auth/device/poll?code=any`)).json()
      expect(poll.status).toBe("expired")
      const creds = await loadZenCredentials()
      expect(creds).toBeNull()
    } finally {
      mockGateway.stop()
    }
  })
})
