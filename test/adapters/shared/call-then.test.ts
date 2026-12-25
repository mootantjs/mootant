import { describe, expect, it, vi } from 'vitest'

import { callThen } from '../../../adapters/shared/call-then'

describe('callThen', () => {
  it('reports what a function returns once it returned', () => {
    let order: unknown[] = []
    let result = callThen(
      (...given) => {
        order.push(given)
        return 'made'
      },
      ['a.txt', 1],
      value => {
        order.push(value)
      },
    )

    expect(result).toBe('made')
    expect(order).toStrictEqual([['a.txt', 1], 'made'])
  })

  it('reports the value of a promise before the code gets it', async () => {
    let order: string[] = []
    let result = callThen(
      () => Promise.resolve('made'),
      [],
      value => {
        order.push(`reported ${String(value)}`)
      },
    )

    expect(order).toStrictEqual([])

    order.push(`got ${String(await result)}`)

    expect(order).toStrictEqual(['reported made', 'got made'])
  })

  it.each([[[]], [[null]], [[undefined]], [[null, 'made']], [[null, 1, 2]]])(
    'gives the callback of a call that succeeded the arguments %j and no other, after the report',
    given => {
      let order: unknown[] = []
      callThen(
        (_file, callback) => {
          ;(callback as (...values: unknown[]) => void)(...given)
        },
        [
          'a.txt',
          (...values: unknown[]) => {
            order.push(values)
          },
        ],
        value => {
          order.push(value)
        },
      )

      expect(order).toStrictEqual([given[1], given])
    },
  )

  it('reports nothing for a call that fails, whose error the code gets as it is', async () => {
    let after = vi.fn<(value: unknown) => void>()
    let error = new Error('failed')
    let received: unknown[] = []

    expect(() =>
      callThen(
        () => {
          throw error
        },
        [],
        after,
      ),
    ).toThrow(error)
    await expect(
      callThen(() => Promise.reject(error), [], after),
    ).rejects.toThrow(error)

    callThen(
      callback => {
        ;(callback as (...values: unknown[]) => void)(error)
      },
      [
        (...values: unknown[]) => {
          received.push(...values)
        },
      ],
      after,
    )

    expect(received).toStrictEqual([error])
    expect(after).not.toHaveBeenCalled()
  })

  it('keeps an error of the report away from the code', async () => {
    let received: unknown[] = []
    /**
     * Fails to report.
     */
    function after(): void {
      throw new Error('mootant')
    }

    expect(callThen(() => 'made', [], after)).toBe('made')
    await expect(
      callThen(() => Promise.resolve('made'), [], after),
    ).resolves.toBe('made')

    callThen(
      callback => {
        ;(callback as (...values: unknown[]) => void)(null, 'made')
      },
      [
        (...values: unknown[]) => {
          received.push(...values)
        },
      ],
      after,
    )

    expect(received).toStrictEqual([null, 'made'])
  })

  it('waits for a promise after code replaced the global one', async () => {
    let after = vi.fn<(value: unknown) => void>()
    let error = new Error('failed')
    let made = Promise.resolve('made')
    let failed = Promise.reject(error)
    vi.stubGlobal('Promise', class {})
    let results: unknown[]
    try {
      results = [
        callThen(() => made, [], after),
        callThen(() => failed, [], after),
      ]
    } finally {
      vi.unstubAllGlobals()
    }

    expect(after).not.toHaveBeenCalled()
    await expect(results[0]).resolves.toBe('made')
    await expect(results[1]).rejects.toThrow(error)
    expect(after.mock.calls).toStrictEqual([['made']])
  })

  it('calls no function code replaced after this module loaded', () => {
    let spy = vi.spyOn(Reflect, 'apply')
    let received: unknown[] = []
    callThen(
      callback => {
        ;(callback as (...values: unknown[]) => void)(null)
      },
      [
        (...values: unknown[]) => {
          received.push(...values)
        },
      ],
      () => {},
    )
    let calls = spy.mock.calls.length
    vi.restoreAllMocks()

    expect(calls).toBe(0)
    expect(received).toStrictEqual([null])
  })
})
