import { describe, expect, it } from 'vitest'
import { runInNewContext } from 'node:vm'

import { getThrownMessage } from '../../../core/plugins/get-thrown-message'

describe('getThrownMessage', () => {
  it.each<[string, unknown]>([
    ['an error', new RangeError('no scale')],
    ['an error of another realm', runInNewContext('new Error("no scale")')],
    ['an object with a message', { message: 'no scale' }],
    [
      'an object without a prototype',
      Object.assign(Object.create(null) as object, { message: 'no scale' }),
    ],
    ['a text', 'no scale'],
  ])('reads the message of %s', (_title, thrown) => {
    expect(getThrownMessage(thrown)).toBe('no scale')
  })

  it.each<[string, unknown]>([
    [
      'an error without a message',
      Object.assign(new Error('no scale'), { message: '' }),
    ],
    ['an object without a prototype', Object.create(null)],
    ['an object that has no text', { message: Object.create(null) as unknown }],
    [
      'an object whose message throws',
      {
        get message(): string {
          throw new Error('no scale')
        },
      },
    ],
    ['an empty text', ''],
    ['a number', 404],
    ['undefined', undefined],
    ['null', null],
  ])('says that %s has no message', (_title, thrown) => {
    expect(getThrownMessage(thrown)).toBe('it threw a value without a message.')
  })
})
