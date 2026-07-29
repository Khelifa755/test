// Cross-platform helper to open a URL in the user's default browser.
// Returns silently if the browser cannot be launched (headless / SSH / permission error).
// Callers should always print the URL first so the user can copy it as a fallback.
export async function openUrl(url: string): Promise<void> {
  const { execFile } = await import("child_process")
  const { promisify } = await import("util")
  const exec = promisify(execFile)

  if (process.platform === "darwin") {
    await exec("open", [url])
    return
  }

  if (process.platform === "win32") {
    // `start` is a shell built-in, so we need cmd /c
    const { spawn } = await import("child_process")
    await new Promise<void>((resolve) => {
      const child = spawn("cmd", ["/c", "start", "", url], { stdio: "ignore", detached: true })
      child.once("error", resolve) // treat failures as silent
      child.once("spawn", resolve)
      child.unref()
    })
    return
  }

  // Linux / everything else — try xdg-open, fall back to other openers
  for (const bin of ["xdg-open", "sensible-browser", "x-www-browser", "gnome-open"]) {
    try {
      await exec(bin, [url])
      return
    } catch {}
  }
}
