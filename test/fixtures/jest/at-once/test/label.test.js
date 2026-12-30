const { setTimeout: sleep } = require('node:timers/promises')

const { label } = require('../src/label')

// Long enough for two runs that start together to meet.
test('names one', async () => {
  await sleep(200)
  expect(label(1)).toBe('one')
})
