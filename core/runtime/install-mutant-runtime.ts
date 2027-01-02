import type { MutantRuntime } from '../../types/adapter/mutant-runtime'

import { createMutantRuntime } from './create-mutant-runtime'
import { RUNTIME_SYMBOL_KEY } from './runtime-symbol-key'
import { RUNTIME_GLOBAL } from './runtime-global'

/**
 * Installs the mutant runtime as `globalThis.__mootant`, where switched code
 * calls `hit` at every mutant site, and as `Math[Symbol.for('mootant')]`, where
 * switched Vue templates call it. The property of `Math` is not enumerable, and
 * `Object.getOwnPropertyNames(Math)` does not list a symbol key, so code that
 * walks `Math` does not see it. A runtime already installed in the process is
 * returned as is, since switched code may already hold it. A new runtime starts
 * with the original code active, no coverage and no hit limit.
 *
 * @returns The runtime of the process.
 */
export function installMutantRuntime(): MutantRuntime {
  let runtime =
    (Reflect.get(globalThis, RUNTIME_GLOBAL) as MutantRuntime | undefined) ??
    createMutantRuntime()
  Reflect.set(globalThis, RUNTIME_GLOBAL, runtime)
  Object.defineProperty(Math, Symbol.for(RUNTIME_SYMBOL_KEY), {
    configurable: true,
    enumerable: false,
    value: runtime,
    writable: true,
  })
  return runtime
}
