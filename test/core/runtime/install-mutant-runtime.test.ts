import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'

import { installMutantRuntime } from '../../../core/runtime/install-mutant-runtime'

describe('installMutantRuntime', () => {
  beforeEach(() => {
    vi.stubGlobal('__mootant', undefined)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('installs a runtime with the original code active', () => {
    let runtime = installMutantRuntime()

    expect(Reflect.get(globalThis, '__mootant')).toBe(runtime)
    expect(runtime).toMatchObject({ coverage: null, active: null, hits: 0 })
  })

  it('returns the runtime already installed', () => {
    let runtime = installMutantRuntime()

    expect(installMutantRuntime()).toBe(runtime)
  })

  it('puts the runtime on Math under a symbol that walks of Math miss', () => {
    let key = Symbol.for('mootant')
    Reflect.set(Math, key, 'stale')
    let runtime = installMutantRuntime()

    expect(Reflect.get(Math, key)).toBe(runtime)
    expect(Object.getOwnPropertyNames(Math)).not.toContain('mootant')
    expect(Object.getOwnPropertyDescriptor(Math, key)).toMatchObject({
      configurable: true,
      enumerable: false,
    })
  })
})
