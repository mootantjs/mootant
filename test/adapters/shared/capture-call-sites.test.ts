import { describe, expect, it, vi } from 'vitest'

import { captureCallSites } from '../../../adapters/shared/capture-call-sites'

/**
 * Lists the names of the functions that led to this one.
 *
 * @param limit - How many to list at most.
 * @returns Names, that of its caller first.
 */
function callee(limit = 1): (string | null)[] {
  return captureCallSites(callee, limit).map(site => site.getFunctionName())
}

/**
 * Calls `callee` from a function with a name.
 *
 * @param limit - How many functions to list at most.
 * @returns What `callee` listed.
 */
function caller(limit?: number): (string | null)[] {
  return callee(limit)
}

/**
 * Throws as code of a test may.
 */
function fail(): never {
  throw new TypeError('handler')
}

describe('captureCallSites', () => {
  it('lists the calls that led to the function, up to the limit', () => {
    expect(caller()).toStrictEqual(['caller'])
    expect(caller(3)).toHaveLength(3)
    expect(caller(3)[0]).toBe('caller')
  })

  it('works with the settings of Error a test makes and keeps them', () => {
    let { prepareStackTrace, stackTraceLimit } = Error
    let prepare = vi.fn<() => string>(() => 'text')
    Error.stackTraceLimit = 0
    Error.prepareStackTrace = prepare
    let names = caller()
    let kept = [Error.stackTraceLimit, Error.prepareStackTrace]
    Reflect.deleteProperty(Error, 'prepareStackTrace')
    let without = caller()
    let added = Object.hasOwn(Error, 'prepareStackTrace')
    Error.stackTraceLimit = stackTraceLimit
    Error.prepareStackTrace = prepareStackTrace

    expect(names).toStrictEqual(['caller'])
    expect(kept).toStrictEqual([0, prepare])
    expect(prepare).not.toHaveBeenCalled()
    expect(without).toStrictEqual(['caller'])
    expect(added).toBe(false)
  })

  it('works without Error.captureStackTrace, which a test may remove', () => {
    let descriptor = Object.getOwnPropertyDescriptor(
      Error,
      'captureStackTrace',
    )!
    Reflect.deleteProperty(Error, 'captureStackTrace')
    let names = caller()
    Object.defineProperty(Error, 'captureStackTrace', descriptor)

    expect(names).toStrictEqual(['caller'])
  })

  it.each<[string, PropertyDescriptor]>([
    ['is missing', { value: undefined }],
    ['gives texts', { value: () => ['text'] }],
    ['throws', { value: fail }],
  ])(
    'lists none and keeps the settings of Error where they are fixed and the handler %s',
    (_, descriptor) => {
      let { prepareStackTrace, stackTraceLimit } = Error
      Object.defineProperty(Error, 'prepareStackTrace', {
        configurable: true,
        writable: false,
        ...descriptor,
      })
      let names = caller()
      let kept = [Error.stackTraceLimit, Error.prepareStackTrace]
      Object.defineProperty(Error, 'prepareStackTrace', {
        value: prepareStackTrace,
        configurable: true,
        writable: true,
      })

      expect(names).toStrictEqual([])
      expect(kept).toStrictEqual([stackTraceLimit, descriptor.value])
    },
  )

  it.each(['prepareStackTrace', 'stackTraceLimit'] as const)(
    'lists none where Error.%s is an accessor, which it does not call',
    name => {
      let before = { ...Error }
      let get = vi.fn<() => number>(() => 10)
      let set = vi.fn<() => void>()
      Object.defineProperty(Error, name, { configurable: true, get, set })
      let names = caller()
      let calls = [...get.mock.calls, ...set.mock.calls]
      Object.defineProperty(Error, name, {
        value: before[name],
        configurable: true,
        writable: true,
      })

      expect(names).toStrictEqual([])
      expect(calls).toStrictEqual([])
      expect({ ...Error }).toStrictEqual(before)
    },
  )

  it('lists the calls where the limit is fixed, as far as it goes', () => {
    let descriptor = Object.getOwnPropertyDescriptor(Error, 'stackTraceLimit')!
    Object.defineProperty(Error, 'stackTraceLimit', {
      ...descriptor,
      writable: false,
      value: 1,
    })
    let names = caller(3)
    Object.defineProperty(Error, 'stackTraceLimit', descriptor)

    expect(names).toStrictEqual(['caller'])
  })

  it('lists none and keeps the settings of Error where reading the stack throws', () => {
    let { prepareStackTrace, stackTraceLimit } = Error
    vi.stubGlobal('Error', { prepareStackTrace: fail })
    let names = caller()
    vi.unstubAllGlobals()

    expect(names).toStrictEqual([])
    expect([Error.prepareStackTrace, Error.stackTraceLimit]).toStrictEqual([
      prepareStackTrace,
      stackTraceLimit,
    ])
  })
})
