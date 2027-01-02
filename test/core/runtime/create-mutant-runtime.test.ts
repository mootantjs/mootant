import { describe, expect, it } from 'vitest'

import { createMutantRuntime } from '../../../core/runtime/create-mutant-runtime'
import { isHitLimitError } from '../../../core/runtime/is-hit-limit-error'

describe('createMutantRuntime', () => {
  it('creates a runtime with the original code active', () => {
    let runtime = createMutantRuntime()

    expect(runtime).toMatchObject({
      hitLimit: Infinity,
      coverage: null,
      reached: false,
      active: null,
      hits: 0,
    })
    expect(runtime.hit('a')).toBe(false)
    expect(runtime.hits).toBe(1)
  })

  it('checks the sites of several removals until one is active', () => {
    let runtime = createMutantRuntime()
    runtime.active = 'b'

    expect(runtime.hitAny(['a', 'b', 'c'])).toBe(true)
    expect(runtime.hits).toBe(2)
    expect(runtime.reached).toBe(true)
    expect(runtime.hitAny(['c', 'd'])).toBe(false)
    expect(runtime.hits).toBe(4)
  })

  it('drops the gaps of an array and spreads nothing without the array iterator', () => {
    let runtime = createMutantRuntime()
    let array = [1, runtime.gap, 2, runtime.gap]
    let iterator = Reflect.get(
      Array.prototype,
      Symbol.iterator,
    ) as () => unknown
    let calls = 0
    Reflect.set(Array.prototype, Symbol.iterator, function (this: unknown) {
      calls += 1
      return Reflect.apply(iterator, this, [])
    })
    let cut: unknown
    let spread: unknown[]
    try {
      cut = runtime.cut(array)
      spread = [...runtime.none]
    } finally {
      Reflect.set(Array.prototype, Symbol.iterator, iterator)
    }

    expect(calls).toBe(0)
    expect(cut).toBe(array)
    expect(array).toStrictEqual([1, 2])
    expect(spread).toStrictEqual([])
  })

  it('tells the active site and records that it was reached', () => {
    let runtime = createMutantRuntime()
    runtime.active = 'b'

    expect(runtime.hit('a')).toBe(false)
    expect(runtime.reached).toBe(false)
    expect(runtime.hit('b')).toBe(true)
    expect(runtime.reached).toBe(true)
    expect(runtime.hits).toBe(2)
  })

  it('collects the ids of evaluated sites while coverage is a set', () => {
    let runtime = createMutantRuntime()
    runtime.hit('a')
    let coverage = new Set<string>()
    runtime.coverage = coverage
    runtime.hit('b')
    runtime.hit('c')
    runtime.hit('b')

    expect([...coverage]).toStrictEqual(['b', 'c'])
  })

  it('throws past the hit limit until the hits are reset', () => {
    let runtime = createMutantRuntime()
    runtime.hitLimit = 2
    let coverage = new Set<string>()
    runtime.coverage = coverage
    runtime.active = 'a'
    runtime.hit('a')
    runtime.hit('a')

    let errors = [() => runtime.hit('b'), () => runtime.hit('a')].map(call => {
      try {
        call()
        return null
      } catch (error) {
        return error
      }
    })

    expect(errors.every(isHitLimitError)).toBe(true)
    expect(String(errors[0])).toContain('after 2 evaluations')
    expect([...coverage]).toStrictEqual(['a'])

    runtime.hits = 0

    expect(runtime.hit('a')).toBe(true)
  })

  it('works when the hit function is called detached', () => {
    let runtime = createMutantRuntime()
    let { hit } = runtime

    expect(hit('a')).toBe(false)
    expect(runtime.hits).toBe(1)
  })
})
