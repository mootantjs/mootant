import { existsSync, unlinkSync, writeFileSync } from 'node:fs'

let ticket = new URL('../ticket', import.meta.url)

// Makes a file that must not be there yet, as a test that uses a fixed path
// does. A later test has to remove it, or the next run of the test file fails.
export function takeTicket() {
  writeFileSync(ticket, '', { flag: 'wx' })
}

export function returnTicket() {
  unlinkSync(ticket)
}

export function hasTicket() {
  return existsSync(ticket)
}
