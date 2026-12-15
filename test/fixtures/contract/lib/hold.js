import {
  appendFileSync,
  readFileSync,
  writeFileSync,
  unlinkSync,
} from 'node:fs'

import { wait } from './wait.js'

let lock = new URL('../price.lock', import.meta.url)
let log = new URL('../lock.log', import.meta.url)

function isAlive(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

function readHolder() {
  try {
    return Number(readFileSync(lock, 'utf8'))
  } catch {
    return null
  }
}

// Takes the lock of a test file as it loads, as a test that uses a fixed file
// or port would, and never fails the test file. Each take adds a line to
// lock.log: `hold`, or `overlap` while another live process holds the lock,
// or `stale` for a lock that a killed process left behind. The load then goes
// on a while, outside any timeout of the test runner, so that two units of the
// test file that start close together overlap.
export async function hold() {
  take()
  await wait(300)
}

function take() {
  try {
    writeFileSync(lock, String(process.pid), { flag: 'wx' })
    appendFileSync(log, `hold ${process.pid}\n`)
    return
  } catch (error) {
    if (error.code !== 'EEXIST') {
      throw error
    }
  }
  let holder = readHolder()
  if (holder === null || (holder !== process.pid && isAlive(holder))) {
    appendFileSync(log, `overlap ${process.pid} ${holder}\n`)
    return
  }
  writeFileSync(lock, String(process.pid))
  appendFileSync(log, `stale ${process.pid} ${holder}\n`)
}

export function release() {
  if (readHolder() === process.pid) {
    unlinkSync(lock)
  }
}
