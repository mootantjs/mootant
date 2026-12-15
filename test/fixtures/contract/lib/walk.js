import { appendFileSync } from 'node:fs'

import { getStep } from '../src/step.js'

// Not mutated: a loop without mutant sites, so only a watchdog stops it when a
// mutant makes the step 0. Each walk first adds the id of its process to
// walk.log, which tells when a unit has started to hang.
export function walk(n) {
  appendFileSync(new URL('../walk.log', import.meta.url), `${process.pid}\n`)
  let step = getStep(true, 1, 0)
  let i = 0
  while (i < n) {
    i += step
  }
  return i
}
