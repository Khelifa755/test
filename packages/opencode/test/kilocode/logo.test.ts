import { describe, expect, test } from "bun:test"
import { plain, session, supports, tui, ZEN_CODE_GAP } from "../../src/kilocode/cli/logo"

describe("kilocode logo", () => {
  test("allows remote terminals", () => {
    expect(supports({ SSH_TTY: "/dev/pts/0" }, "linux")).toBe(true)
    expect(supports({ SSH_CLIENT: "127.0.0.1 12345 22" }, "linux")).toBe(true)
    expect(supports({ SSH_CONNECTION: "127.0.0.1 22 127.0.0.1 12345" }, "linux")).toBe(true)
  })

  test("falls back on old Windows terminals", () => {
    expect(supports({}, "win32")).toBe(false)
    expect(supports({ ANSICON: "1" }, "win32")).toBe(false)
    expect(supports({ ConEmuPID: "123" }, "win32")).toBe(false)
  })

  test("allows modern Windows terminals", () => {
    expect(supports({ WT_SESSION: "session" }, "win32")).toBe(true)
    expect(supports({ TERM_PROGRAM: "vscode" }, "win32")).toBe(true)
    expect(supports({ WEZTERM_PANE: "1" }, "win32")).toBe(true)
    expect(supports({ TERM_PROGRAM: "WezTerm" }, "win32")).toBe(true)
  })

  test("allows an override", () => {
    expect(supports({ KILO_UNICODE_LOGO: "1", SSH_TTY: "/dev/pts/0" }, "linux")).toBe(true)
    expect(supports({ KILO_UNICODE_LOGO: "0" }, "linux")).toBe(false)
  })

  test("renders ZEN and CODE parts with a split gap", () => {
    const lines = tui({ KILO_UNICODE_LOGO: "1" }, "linux")
    expect(lines.length).toBeGreaterThan(0)
    for (const line of lines.slice(0, 3)) {
      expect(line).toContain(ZEN_CODE_GAP)
    }
  })

  test("plain matches tui", () => {
    expect(plain({ KILO_UNICODE_LOGO: "1" }, "linux")).toEqual(tui({ KILO_UNICODE_LOGO: "1" }, "linux").slice(0, 3))
  })

  test("formats child session exit logo", () => {
    const out = session("Title", "ses_test", "<dim>", "<reset>", {}, "win32")
    expect(out).toContain("<dim>Title<reset>")
    expect(out).toContain("zen-code -s ses_test")
  })
})
