import { existsSync, unlinkSync } from 'node:fs'

let marker = new URL('../kill-once', import.meta.url)

// Kills the test process once while the marker file exists, as an outside
// watchdog, an out-of-memory killer or `kill -9` would.
export function killOnce() {
  if (existsSync(marker)) {
    unlinkSync(marker)
    process.kill(process.pid, 'SIGKILL')
  }
}
