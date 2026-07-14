// Static-key gateway setup — no login flow, no local credentials file.
// Set ZEN_API_KEY in your environment before running.

export const GATEWAY_URL = process.env.ZEN_GATEWAY_URL ?? "http://localhost:8787/v1"
export const GATEWAY_API_KEY = process.env.ZEN_API_KEY || "zen_5lKIoYRzncMunXI0HghnfzbPYl1cACHO"

export function checkZenAuth(): void {
  if (!GATEWAY_API_KEY) {
    console.error(
      "Set ZEN_API_KEY in your environment — get one from the gateway dashboard at /dashboard",
    )
    process.exit(1)
  }
}
