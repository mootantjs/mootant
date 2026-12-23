import { describe, expect, it, vi } from 'vitest'

import type { ActiveMutator } from '../../../types/mutator/active-mutator'
import type { MutatorMeta } from '../../../types/mutator/mutator-meta'

import { assertMutatorOptions } from '../../../core/plugins/assert-mutator-options'

/**
 * Where the setting of the mutator of the tests comes from.
 */
const SOURCE = 'mootant.config.ts'

/**
 * Builds an active mutator of a plugin.
 *
 * @param meta - Members of its description that the test sets.
 * @returns Mutator that is on with the option `round`.
 */
function createActive(meta: Partial<MutatorMeta<object>> = {}): ActiveMutator {
  return {
    mutator: {
      meta: { description: 'Removes a rounding call.', ...meta },
      create: () => ({}),
    },
    options: Object.freeze({ round: true }),
    id: 'acme/rounding',
    rank: 30,
  }
}

describe('assertMutatorOptions', () => {
  it('takes any options of a mutator without a check', () => {
    expect(() => {
      assertMutatorOptions(createActive(), SOURCE)
    }).not.toThrow()
  })

  it('gives the frozen options to the check once and accepts null', () => {
    let validateOptions = vi.fn<(options: object) => string | null>(() => null)
    let active = createActive({ validateOptions })

    assertMutatorOptions(active, SOURCE)

    expect(validateOptions).toHaveBeenCalledExactlyOnceWith({ round: true })
    expect(validateOptions.mock.calls[0]![0]).toBe(active.options)
  })

  it('calls the check as a method of the description of the mutator', () => {
    let active = createActive({
      validateOptions() {
        return this.description ?? null
      },
    })

    expect(() => {
      assertMutatorOptions(active, SOURCE)
    }).toThrow('are invalid: Removes a rounding call.')
  })

  it('names the mutator and the source of its setting in the problem', () => {
    let active = createActive({
      validateOptions: () => '"rounds" is not an option',
    })

    expect(() => {
      assertMutatorOptions(active, SOURCE)
    }).toThrow(
      new Error(
        'Invalid configuration in mootant.config.ts: the options of "acme/rounding" are invalid: "rounds" is not an option',
      ),
    )
  })

  it.each([
    ['an error', new RangeError('no scale'), 'no scale'],
    [
      'an object without a prototype',
      Object.create(null) as unknown,
      'it threw a value without a message.',
    ],
  ])('reports a check that throws %s', (_title, thrown, message) => {
    let active = createActive({
      validateOptions() {
        throw thrown as Error
      },
    })

    expect(() => {
      assertMutatorOptions(active, SOURCE)
    }).toThrow(
      new Error(
        `Mutator "acme/rounding" failed to check its options in mootant.config.ts: ${message}`,
        { cause: thrown },
      ),
    )
  })

  it.each<[string, unknown]>([
    ['an empty string', ''],
    ['undefined', undefined],
    ['boolean', false],
    ['boolean', true],
    ['object', ['"rounds" is not an option']],
    ['object', Promise.resolve(null)],
  ])('rejects a check that returns %s (%o)', (type, returned) => {
    let active = createActive({ validateOptions: () => returned as null })

    expect(() => {
      assertMutatorOptions(active, SOURCE)
    }).toThrow(
      new TypeError(
        `Mutator "acme/rounding" failed to check its options in mootant.config.ts: validateOptions must synchronously return the text of a problem or null, not ${type}.`,
      ),
    )
  })

  it('handles the rejection of a check written as an async function', async () => {
    let active = createActive({
      validateOptions: () =>
        Promise.reject(new Error('Invalid round')) as never,
    })
    let listener = vi.fn<() => void>()
    process.on('unhandledRejection', listener)
    try {
      expect(() => {
        assertMutatorOptions(active, SOURCE)
      }).toThrow('validateOptions must synchronously return')
      await new Promise(resolve => {
        setImmediate(resolve)
      })
    } finally {
      process.off('unhandledRejection', listener)
    }

    expect(listener).not.toHaveBeenCalled()
  })
})
