import { vi } from 'vitest'

/**
 * Keeps a remover of every listener added to a target from now on, so a test
 * can take away what a started page added to the shared document and window,
 * where it would answer the events of a later test too. The spy goes away with
 * `vi.restoreAllMocks()`; the listeners stay until the removers run.
 *
 * @param target - Document or window.
 * @param removers - List that gets a function per added listener that removes
 *   it again.
 */
export function trackListeners(
  target: EventTarget,
  removers: (() => void)[],
): void {
  let add = target.addEventListener.bind(target)
  vi.spyOn(target, 'addEventListener').mockImplementation(
    (name, listener, options) => {
      removers.push(() => {
        target.removeEventListener(name, listener, options)
      })
      add(name, listener, options)
    },
  )
}
