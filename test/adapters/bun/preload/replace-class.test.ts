import { describe, expect, it, vi } from 'vitest'

import { replaceClass } from '../../../../adapters/bun/preload/replace-class'

/**
 * Makes an object with a class under two names.
 *
 * @returns The object and the class.
 */
function createHolder(): {
  holder: Record<'Reader' | 'Other', new (name: string) => { name: string }>
  Reader: new (name: string) => { name: string }
} {
  class Reader {
    public static kind = 'static'

    public readonly name: string

    public constructor(name: string) {
      this.name = name
    }
  }
  return { holder: { Other: Reader, Reader }, Reader }
}

describe('replaceClass', () => {
  it('has a function make the instances of a class, under each of its names', () => {
    let { holder } = createHolder()
    let construct = vi.fn(
      (make: (...given: unknown[]) => object, [name]: unknown[]) =>
        make(`${String(name)}!`),
    )
    replaceClass(holder, ['Reader', 'Other'], construct)
    let first = new holder.Reader('a')
    let second = new holder.Other('b')

    expect([first.name, second.name]).toStrictEqual(['a!', 'b!'])
    expect(holder.Other).toBe(holder.Reader)
    expect(construct).toHaveBeenCalledTimes(2)
  })

  it('keeps instanceof, the constructor of the instances, static members and the classes made from it', () => {
    let { holder, Reader } = createHolder()
    let before = new Reader('before')
    replaceClass(holder, ['Reader'], (make, given) => make(...given))
    class Own extends holder.Reader {}
    let own = new Own('own')

    expect(own).toBeInstanceOf(Own)
    expect(own).toBeInstanceOf(Reader)
    expect(own).toBeInstanceOf(holder.Reader)
    expect(own.name).toBe('own')
    expect(before).toBeInstanceOf(holder.Reader)
    expect(before.constructor).toBe(holder.Reader)
    expect(holder.Reader.name).toBe('Reader')
    expect(Reflect.get(holder.Reader, 'kind')).toBe('static')
  })
})
