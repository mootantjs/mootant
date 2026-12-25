import { expect, mock, spyOn, test } from 'bun:test'

import { quit } from '../src/quit.ts'

test('keeps going without an error', () => {
  quit(0)
})

test('ends with the code of the error', () => {
  let exit = spyOn(process, 'exit').mockImplementation((() => {}) as never)
  quit(2)
  expect(exit).toHaveBeenCalledWith(2)
  mock.restore()
})
