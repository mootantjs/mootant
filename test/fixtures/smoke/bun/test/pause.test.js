import { test } from 'bun:test'

import { PAUSED } from '../src/pause.js'

// Loops without reaching a mutant, so only the watchdog of mootant stops it.
test('waits while paused', () => {
  while (PAUSED) {
    // Spin.
  }
})
