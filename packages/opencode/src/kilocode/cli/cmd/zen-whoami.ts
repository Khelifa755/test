import type { Argv } from "yargs"
import { cmd } from "@/cli/cmd/cmd"
import { loadZenCredentials } from "@/kilocode/zen-gateway"

export const ZenWhoamiCommand = cmd({
  command: "zen-whoami",
  aliases: ["zen whoami"],
  describe: "show the currently logged-in Zen account",
  builder: (y: Argv) => y,
  handler: async () => {
    const creds = await loadZenCredentials()
    if (!creds) {
      process.stderr.write("Not logged in. Run `zen login` to authenticate.\n")
      process.exit(1)
    }
    process.stdout.write(`  ${creds.email}\n`)
  },
})
