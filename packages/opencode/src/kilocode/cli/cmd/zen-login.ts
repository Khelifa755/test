import type { Argv } from "yargs"
import { cmd } from "@/cli/cmd/cmd"
import { GATEWAY_URL, saveZenCredentials, loadZenCredentials } from "@/kilocode/zen-gateway"
import { openUrl } from "@/kilocode/cli/open-url"

type DeviceStartResponse = {
  device_code: string
  verification_url: string
  expires_in: number
  poll_interval: number
}

type PollResponse = {
  status: "pending" | "approved" | "expired" | "not_found" | "already_claimed"
  api_key?: string
  email?: string
}

function mask(key: string): string {
  if (key.length <= 10) return "***"
  return key.slice(0, 6) + "..." + key.slice(-4)
}

export const ZenLoginCommand = cmd({
  command: ["login", "zen-login"],
  aliases: ["zen login"],
  describe: "log in to your Zen account via browser",
  builder: (y: Argv) => y,
  handler: async () => {
    // kilocode_change start - Case 1: check for a valid stored credential before starting the browser flow
    const stored = await loadZenCredentials()
    if (stored?.apiKey) {
      try {
        const check = await fetch(`${GATEWAY_URL}/models`, {
          headers: { authorization: `Bearer ${stored.apiKey}` },
        })
        if (check.ok) {
          process.stdout.write(`\n  ✓ Already logged in as ${stored.email}.\n\n`)
          return
        }
        // 401 or unexpected status — fall through to re-authenticate
        if (process.stdout.isTTY) {
          process.stdout.write("  Stored credentials are invalid or expired — re-authenticating...\n")
        }
      } catch {
        // Network error — fall through so user can still reach the browser flow
        if (process.stdout.isTTY) {
          process.stdout.write("  Could not verify credentials (network error) — re-authenticating...\n")
        }
      }
    }
    // kilocode_change end

    // Step 1: start the device authorization
    let start: DeviceStartResponse
    try {
      const res = await fetch(`${GATEWAY_URL}/auth/device/start`, { method: "POST" })
      if (!res.ok) {
        process.stderr.write(`Failed to start login (${res.status}). Is the gateway reachable?\n`)
        process.exit(1)
      }
      start = (await res.json()) as DeviceStartResponse
    } catch (err) {
      process.stderr.write(`Network error starting login: ${err instanceof Error ? err.message : String(err)}\n`)
      process.exit(1)
    }

    const { device_code, verification_url, expires_in, poll_interval } = start

    // Step 2: show the verification URL prominently so the user can copy it if the browser fails
    process.stdout.write("\n")
    process.stdout.write("  Open this URL in your browser to log in:\n\n")
    process.stdout.write(`  ${verification_url}\n\n`)

    // Step 3: attempt to open the browser (fail silently — printed URL is the real fallback)
    await openUrl(verification_url).catch(() => {})

    // Step 4: poll until approved, expired, or timeout
    const deadline = Date.now() + expires_in * 1000
    const interval = Math.max(1, poll_interval) * 1000

    const frames = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"]
    let frame = 0
    let approved: { api_key: string; email: string } | undefined

    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, interval))

      if (process.stdout.isTTY) {
        process.stdout.write(`\r  ${frames[frame % frames.length]} Waiting for you to finish logging in...`)
        frame++
      } else if (frame % 3 === 0) {
        process.stdout.write("Waiting for you to finish logging in...\n")
      }
      frame++

      let poll: PollResponse
      try {
        const res = await fetch(`${GATEWAY_URL}/auth/device/poll?code=${encodeURIComponent(device_code)}`)
        if (!res.ok && res.status !== 410) {
          process.stderr.write(`\nNetwork error during poll (${res.status}). Retrying...\n`)
          continue
        }
        poll = (await res.json()) as PollResponse
      } catch (err) {
        process.stderr.write(`\nNetwork error during poll: ${err instanceof Error ? err.message : String(err)}\n`)
        process.exit(1)
      }

      if (poll.status === "approved" && poll.api_key && poll.email) {
        approved = { api_key: poll.api_key, email: poll.email }
        break
      }

      if (poll.status === "expired" || poll.status === "not_found" || poll.status === "already_claimed") {
        if (process.stdout.isTTY) process.stdout.write("\n")
        process.stderr.write("Login expired. Run `zencode login` again.\n")
        process.exit(1)
      }

      // status === "pending" — keep polling
    }

    if (!approved) {
      if (process.stdout.isTTY) process.stdout.write("\n")
      process.stderr.write("Login timed out. Run `zencode login` again.\n")
      process.exit(1)
    }

    if (process.stdout.isTTY) process.stdout.write("\n")

    // Step 5: save credentials (owner-only permissions via mode 0o600, handled by saveZenCredentials)
    const creds = { apiKey: approved.api_key, email: approved.email }
    await saveZenCredentials(creds)

    // Expose via env so checkZenAuth() in the run handler picks it up without re-reading disk
    process.env.ZEN_API_KEY = creds.apiKey

    process.stdout.write(`\n  ✓ Logged in as ${creds.email} (key: ${mask(creds.apiKey)})\n\n`)

    // Step 6: chain into the full TUI — same entry point as running the CLI with no arguments.
    // TuiThreadCommand is the correct entrypoint: it spawns the server worker, sets up the
    // RPC fetch bridge, and launches the SolidJS renderer. RunCommand's interactive mode
    // (runInteractiveLocalMode) bypasses the worker and fails because the in-process server
    // isn't available outside the worker's Effect runtime.
    const { TuiThreadCommand } = await import("@/cli/cmd/tui/thread")
    await (TuiThreadCommand.handler as (args: Record<string, unknown>) => Promise<void>)({
      project: undefined,
      model: undefined,
      continue: false,
      session: undefined,
      fork: false,
      cloudFork: false,
      prompt: undefined,
      agent: undefined,
      // network defaults — same as if the CLI was invoked with no flags
      port: 0,
      hostname: "127.0.0.1",
      mdns: false,
      "mdns-domain": "zencode.local",
      cors: [],
    })
  },
})
