import { createContext, runInContext } from 'node:vm'
import { describe, expect, it, vi } from 'vitest'

import { isCalledByObjectKeys } from '../../../adapters/shared/is-called-by-object-keys'

/**
 * Lists the names of a proxy whose trap asks what called it.
 *
 * @param list - Lists the names of the object it gets.
 * @returns What the trap was told.
 */
function ask(list: (proxy: Record<string, string>) => unknown): boolean[] {
  let answers: boolean[] = []
  list(
    new Proxy<Record<string, string>>(
      { A: '1' },
      {
        ownKeys: target => {
          answers.push(isCalledByObjectKeys())
          return Reflect.ownKeys(target)
        },
      },
    ),
  )
  return answers
}

/**
 * Lists the names of an object with a function of its own named as the built-in
 * one.
 *
 * @param object - Object to list.
 * @returns Copy of the object.
 */
function keys(object: object): object {
  return { ...object }
}

describe('isCalledByObjectKeys', () => {
  it.each([
    ['a call', (proxy: object) => Object.keys(proxy)],
    ['a callback', (proxy: object) => [proxy].map(Object.keys)],
    ['another proxy', (proxy: object) => Object.keys(new Proxy(proxy, {}))],
    [
      'another realm',
      (proxy: object) =>
        runInContext('Object.keys(proxy)', createContext({ proxy })) as unknown,
    ],
  ])('tells Object.keys from %s', (_, list) => {
    expect(ask(list)).toStrictEqual([true])
  })

  it.each([
    ['descriptors', (proxy: object) => Object.getOwnPropertyDescriptors(proxy)],
    ['own keys', (proxy: object) => Reflect.ownKeys(proxy)],
    ['entries', (proxy: object) => Object.entries(proxy)],
    ['JSON', (proxy: object) => JSON.stringify(proxy)],
    ['a spread', (proxy: object) => ({ ...proxy })],
    ['a function with the same name', keys],
  ])('takes no other listing for it: %s', (_, list) => {
    expect(ask(list)).toStrictEqual([false])
  })

  it('says no when the stack does not tell', () => {
    vi.spyOn(Reflect, 'set').mockReturnValue(false)
    let answers = ask(proxy => Object.keys(proxy))
    vi.restoreAllMocks()

    expect(answers).toStrictEqual([false])
  })
})
