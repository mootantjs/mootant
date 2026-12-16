import { spawn } from 'node:child_process'

/**
 * Opens an address in the default browser of the system: `open` on macOS,
 * `start` of `cmd` on Windows and `xdg-open` elsewhere. Nothing waits for the
 * browser, and a system without one is no error, as the address is printed
 * anyway.
 *
 * @param url - Address to open, without quotes or characters `cmd` reads.
 */
export function openBrowser(url: string): void {
  let windows = process.platform === 'win32'
  let [command, ...arguments_] =
    windows ?
      ['cmd', '/c', 'start', '""', url]
    : [process.platform === 'darwin' ? 'open' : 'xdg-open', url]
  try {
    let child = spawn(command, arguments_, {
      windowsVerbatimArguments: windows,
      windowsHide: true,
      stdio: 'ignore',
      detached: true,
    })
    child.on('error', () => {})
    child.unref()
  } catch {
    /* The address is printed, so the page can be opened by hand. */
  }
}
