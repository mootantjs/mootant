import { describe, expect, it, vi } from 'vitest'

import { replaceMethod } from '../../../../adapters/bun/preload/replace-method'

describe('replaceMethod', () => {
  it('hands the call the method, bound to its object, the arguments and the object', () => {
    let target = {
      add(by: number): number {
        return this.start + by
      },
      start: 40,
    }
    let calls: unknown[][] = []
    replaceMethod(target, 'add', (method, parameters, self) => {
      calls.push([parameters, self])
      return [method(...parameters), method(1)]
    })
    let heir = Object.create(target) as typeof target
    heir.start = 0

    expect(target.add(2)).toStrictEqual([42, 41])
    expect(heir.add(3)).toStrictEqual([3, 1])
    expect(calls).toStrictEqual([
      [[2], target],
      [[3], heir],
    ])
  })

  it('calls no function that a test may have replaced', () => {
    let target = { add: (by: number) => 40 + by }
    replaceMethod(target, 'add', (method, parameters) => method(...parameters))
    let bind = vi.spyOn(Function.prototype, 'bind')
    let apply = vi.spyOn(Reflect, 'apply')
    let sum = target.add(2)
    let calls = [bind.mock.calls.length, apply.mock.calls.length]
    vi.restoreAllMocks()

    expect(sum).toBe(42)
    expect(calls).toStrictEqual([0, 0])
  })

  it('keeps the name, the length and the other fields of the method', () => {
    /**
     * Stands for a method with a field, as `promisify` reads one.
     *
     * @param first - First text.
     * @param second - Second text.
     * @returns Both texts.
     */
    function join(first: string, second: string): string {
      return first + second
    }
    let target = { join: Object.assign(join, { field: 1 }) }
    replaceMethod(target, 'join', () => null)

    expect(target.join).not.toBe(join)
    expect(target.join.name).toBe('join')
    expect(target.join).toHaveLength(2)
    expect(target.join.field).toBe(1)
  })
})
