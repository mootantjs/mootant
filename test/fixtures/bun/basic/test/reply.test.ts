import { expect, test } from 'bun:test'

import { reply } from '../src/reply.ts'

test('answers later', done => {
  reply('a', text => {
    try {
      expect(text).toBe('A')
      done()
    } catch (error) {
      done(error)
    }
  })
}, 200)
