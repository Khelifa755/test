import path from "path"
import { readFile, writeFile, mkdir } from "fs/promises"
import { Global } from "@opencode-ai/core/global"

// The gateway base URL — never shown to or entered by the user.
// Override via ZEN_GATEWAY_URL for local development.
export const GATEWAY_URL = process.env.ZEN_GATEWAY_URL ?? "http://localhost:8787/v1"
export const GATEWAY_API_KEY = process.env.ZEN_API_KEY ?? ""

const CREDS_FILE = path.join(Global.Path.data, "zen-credentials.json")

export type ZenCredentials = { apiKey: string; email: string }

export async function loadZenCredentials(): Promise<ZenCredentials | null> {
  try {
    const raw = JSON.parse(await readFile(CREDS_FILE, "utf8"))
    if (raw && typeof raw.apiKey === "string" && typeof raw.email === "string") {
      return { apiKey: raw.apiKey, email: raw.email }
    }
  } catch {}
  return null
}

export async function saveZenCredentials(creds: ZenCredentials): Promise<void> {
  await mkdir(Global.Path.data, { recursive: true })
  await writeFile(CREDS_FILE, JSON.stringify(creds, null, 2), { mode: 0o600 })
}

export async function clearZenCredentials(): Promise<void> {
  try {
    await writeFile(CREDS_FILE, "")
  } catch {}
}

// Reads the API key from the saved credentials file (or the legacy env var as a last resort).
// Returns undefined when not logged in.
export async function resolveApiKey(): Promise<string | undefined> {
  const creds = await loadZenCredentials()
  if (creds?.apiKey) return creds.apiKey
  return process.env.ZEN_API_KEY || undefined
}

// Synchronous guard called from the run handler — exits non-zero if no key is available.
// Because the run handler needs a synchronous value, we expose a separate async resolve above
// and leave this as the terminal guard (it always reads from env, which is pre-populated by
// the pre-run hook in provider.ts or whichever caller wires it up).
export function checkZenAuth(): void {
  // Allow override via env var (e.g. for CI / scripted use). The file-based flow is the
  // preferred path; env var is a legacy escape hatch that still works.
  const key = process.env.ZEN_API_KEY
  if (!key) {
    process.stderr.write(
      "Not logged in. Run `zen login` to authenticate, or set ZEN_API_KEY in your environment.\n",
    )
    process.exit(1)
  }
}
