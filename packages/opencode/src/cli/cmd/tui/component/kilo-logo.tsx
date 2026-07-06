// kilocode_change new file
import { RGBA } from "@opentui/core"
import { For, type JSX } from "solid-js"
import { useTheme } from "@tui/context/theme"
import { tui, ZEN_CODE_GAP } from "../../../../kilocode/cli/logo"

export function KiloLogo() {
  const { theme, mode } = useTheme()
  const red = RGBA.fromHex("#E5484D")
  const ink = theme.text
  const codeInk = mode() === "light" ? RGBA.fromInts(0, 0, 0) : RGBA.fromInts(255, 255, 255)
  const logo = tui()

  const renderLine = (line: string): JSX.Element[] => {
    const gapIndex = line.indexOf(ZEN_CODE_GAP)
    const zenPart = gapIndex === -1 ? line : line.slice(0, gapIndex)
    const codePart = gapIndex === -1 ? "" : line.slice(gapIndex + ZEN_CODE_GAP.length)

    const zen = (
      <text fg={red} selectable={false}>
        {zenPart}
      </text>
    )
    if (gapIndex === -1) return [zen]

    return [
      zen,
      <text fg={ink} selectable={false}>
        {ZEN_CODE_GAP}
      </text>,
      <text fg={codeInk} selectable={false}>
        {codePart}
      </text>,
    ]
  }

  return (
    <box>
      <For each={logo}>{(line) => <box flexDirection="row">{renderLine(line)}</box>}</For>
    </box>
  )
}
