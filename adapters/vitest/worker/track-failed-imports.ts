/**
 * Transport of Vite's module runner, as far as it is used here.
 */
interface Transport {
  /**
   * Calls a method of the server, such as `fetchModule`, which transforms a
   * module for the runner to evaluate.
   */
  invoke(name: string, data: unknown[]): Promise<unknown>
}

/**
 * Key of the slot on the module runner that keeps the ids of the modules it
 * failed to fetch.
 */
const FAILED_SLOT = Symbol.for('mootant.vitest.failed')

/**
 * Makes Vite's module runner keep the id of each module that a plugin failed to
 * transform as the runner fetched it, as one that rejects the text with mutants
 * does: Vitest gives the id in `__vitest_rollup_error__` of the error. The
 * worker never evaluates such a module, so it is not among the modules the test
 * file depended on (`listDependencies`) unless kept here. The tracking is
 * installed once per module runner; nothing changes when the runner has no
 * transport to wrap.
 *
 * @param runner - Module runner Vitest gave the test runner (`moduleRunner`).
 * @returns Ids of the modules the runner failed to fetch so far, added to as
 *   more fail.
 */
export function trackFailedImports(
  runner: { transport?: Partial<Transport> } | undefined,
): ReadonlySet<string> {
  let kept = Reflect.get(runner ?? {}, FAILED_SLOT) as Set<string> | undefined
  if (kept !== undefined) {
    return kept
  }
  let failed = new Set<string>()
  let transport = runner?.transport
  let invoke = transport?.invoke
  if (typeof invoke !== 'function') {
    return failed
  }
  transport!.invoke = async (name, data) => {
    try {
      return await invoke.call(transport, name, data)
    } catch (error) {
      let details = (error as { __vitest_rollup_error__?: { id?: unknown } })
        .__vitest_rollup_error__
      if (typeof details?.id === 'string') {
        failed.add(details.id)
      }
      throw error
    }
  }
  Reflect.set(runner!, FAILED_SLOT, failed)
  return failed
}
