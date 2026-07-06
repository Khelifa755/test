// kilocode_change - new file
const yes = new Set(["1", "true", "yes", "on"])
const no = new Set(["0", "false", "no", "off"])

const letters = {
  Z: ["█████", "   ██", "█████"],
  E: ["█████", "██   ", "█████"],
  N: ["█   █", "███ █", "█   █"],
  C: [" ████", "██   ", " ████"],
  O: [" ████", "█   █", " ████"],
  D: ["████ ", "█   █", "████ "],
}

const SPACE = " "

function joinWord(word) {
  return word.split("").map((c) => letters[c])
}

function renderWord(word) {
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

function flag(value) {
  const key = value?.toLowerCase()
  if (!key) return
  if (yes.has(key)) return true
  if (no.has(key)) return false
}

function windows(env) {
  if (env.WT_SESSION) return true
  if (env.TERM_PROGRAM === "vscode") return true
  if (env.WEZTERM_PANE) return true
  if (env.TERM_PROGRAM === "WezTerm") return true
  return false
}

export function supports(env = process.env, platform = process.platform) {
  const override = flag(env.KILO_UNICODE_LOGO)
  if (override !== undefined) return override
  if (env.TERM === "dumb") return false
  if (platform === "win32") return windows(env)
  if (env.ConEmuPID) return false
  if (env.ANSICON) return false
  return true
}

export function tui(env = process.env, platform = process.platform) {
  return supports(env, platform) ? logo.tui : logo.tui
}

export function plain(env = process.env, platform = process.platform) {
  return supports(env, platform) ? logo.plain : logo.plain
}

export function session(title, id, dim, normal, env = process.env, platform = process.platform) {
  return [``, `${logo.exit[0]}${dim}${title}${normal}`, `${logo.exit[1]}${dim}zen-code -s ${id}${normal}`, logo.exit[2]].join("\n")
}

export const ZEN_CODE_GAP = GAP
