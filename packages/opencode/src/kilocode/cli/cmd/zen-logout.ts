import type { Argv } from "yargs"
import { cmd } from "@/cli/cmd/cmd"
import { clearZenCredentials, loadZenCredentials } from "@/kilocode/zen-gateway"

export const ZenLogoutCommand = cmd({
  command: ["logout", "zen-logout"],
  aliases: ["zen logout"],
  describe: "log out of your Zen account",
  builder: (y: Argv) => y,
  handler: async () => {
    const creds = await loadZenCredentials()
    await clearZenCredentials()
    if (creds?.email) {
      process.stdout.write(`  Logged out (was: ${creds.email}).\n`)
    } else {
      process.stdout.write("  Not currently logged in.\n")
    }
  },
})
