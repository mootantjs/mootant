import { beforeAll, afterAll } from 'vitest'

/**
 * Takes away the state that an outer mootant keeps on `globalThis` while it
 * runs the tests of mootant itself: that of its tracking of the environment,
 * the files, the module searches and the processes of the worker, by symbol.
 * There is none in a plain run. Only the tests that install such tracking need
 * it: the code under test then installs its own, as in a plain run, and does
 * not pass its receivers to that of the outer run. The state is back once the
 * tests of the file ended, as the outer run stops its tracking only then.
 */
export function hideOuterSlots(): void {
  let slots: (readonly [symbol, unknown])[] = []

  beforeAll(() => {
    slots = Object.getOwnPropertySymbols(globalThis)
      .filter(key => Symbol.keyFor(key)?.startsWith('mootant.'))
      .map(key => [key, Reflect.get(globalThis, key) as unknown] as const)
    for (let [key] of slots) {
      Reflect.deleteProperty(globalThis, key)
    }
  })

  afterAll(() => {
    for (let [key, state] of slots) {
      Reflect.set(globalThis, key, state)
    }
  })
}
