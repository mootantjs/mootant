const { existsSync, rmSync } = require('node:fs')
const path = require('node:path')

const { check, fee } = require('../src/fee')

// A file with the number of this worker makes one run on it fail, as a fixed
// file, port or database would that another run of this test file holds.
let taken = path.join(__dirname, `taken-${process.env.JEST_WORKER_ID}`)

test('gets what it needs', () => {
  if (existsSync(taken)) {
    rmSync(taken)
    throw new Error('Another run holds what this test needs.')
  }
})

test('takes no fee from large orders', () => {
  expect(check(true)).toBe(true)
  expect(fee(200)).toBe(0)
})
