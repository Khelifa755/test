// kilocode_change - new file
const yes = new Set(["1", "true", "yes", "on"])
const no = new Set(["0", "false", "no", "off"])

const letters: Record<string, string[]> = {
  Z: ["█████", "   ██", "█████"],
  E: ["█████", "██   ", "█████"],
  N: ["█   █", "███ █", "█   █"],
  C: [" ████", "██   ", " ████"],
  O: [" ████", "█   █", " ████"],
  D: ["████ ", "█   █", "████ "],
}

const SPACE = " "

function joinWord(word: string) {
  return word.split("").map((c) => letters[c])
}

function renderWord(word: string) {
  return joinWord(word).reduce((acc, rows) => acc.map((row, i) => row + SPACE + rows[i]))
}

const zenWord = renderWord("ZEN")
const codeWord = renderWord("CODE")

const GAP = "   "

const lines = zenWord.map((row, i) => row + GAP + codeWord[i])

const logo = {
  tui: lines,
  plain: lines,
  exit: lines.map((row) => "  " + row),
}

function flag(value?: string) {
  const key = value?.toLowerCase()
  if (!key) return
  if (yes.has(key)) return true
  if (no.has(key)) return false
}

function windows(env: NodeJS.ProcessEnv) {
  if (env.WT_SESSION) return true
  if (env.TERM_PROGRAM === "vscode") return true
  if (env.WEZTERM_PANE) return true
  if (env.TERM_PROGRAM === "WezTerm") return true
  return false
}

export function supports(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform) {
  const override = flag(env.KILO_UNICODE_LOGO)
  if (override !== undefined) return override
  if (env.TERM === "dumb") return false
  if (platform === "win32") return windows(env)
  if (env.ConEmuPID) return false
  if (env.ANSICON) return false
  return true
}

export function tui(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform) {
  return supports(env, platform) ? logo.tui : logo.tui
}

export function plain(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform) {
  return supports(env, platform) ? logo.plain : logo.plain
}

export function session(title: string, id: string, dim: string, normal: string, env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform) {
  return [``, `${logo.exit[0]}${dim}${title}${normal}`, `${logo.exit[1]}${dim}zen-code -s ${id}${normal}`, logo.exit[2]].join("\n")
}

export const ZEN_CODE_GAP = GAP
