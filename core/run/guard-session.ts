import type { AdapterSession } from '../../types/adapter/adapter-session'
import type { CacheInputs } from '../../types/adapter/cache-inputs'
import type { Diagnostic } from '../../types/mutant/diagnostic'

import { waitForSignals } from './wait-for-signals'

/**
 * Wraps the session of a run so that an interrupted run asks nothing more of
 * the test runner: once the signal aborted, a call throws the signal's reason
 * without starting, and a call that was running throws it when it ends,
 * dropping what it gave, so verdicts of units the interrupt stopped never
 * count. Nor do the facts of a unit that come once the signal aborted. A result
 * and the facts of a unit both give way to a signal this process got before and
 * did not handle yet (`waitForSignals`): Ctrl+C and `timeout` signal the test
 * processes as well, so what they gave may come from the interrupt. A running
 * call is awaited, not cut short: the adapter ends it
 * (`AdapterContext.signal`), so `close` never runs alongside it and no
 * rejection is left unhandled. `close` passes through. The facts of the session
 * (`diagnostics`, `version`, `workers`) and whether it has `cacheInputs` and
 * `runBatch` are read from the session itself each time, so a session that
 * keeps them in getters of its class or changes them later reads the same
 * through the guard. Once the signal aborted, `runBatch` is not read at all, as
 * the adapter may have dropped it or what its getter needs: the guard then
 * always has it, and a call throws the reason.
 *
 * @param session - Session the adapter started.
 * @param signal - Signal that interrupts the run.
 * @returns The guarded session.
 */
export function guardSession(
  session: AdapterSession,
  signal: AbortSignal,
): AdapterSession {
  /**
   * Makes a call of the session unless the run is interrupted, and drops what
   * it gives if the run was interrupted meanwhile.
   *
   * @param call - Call of the session.
   * @returns What the call gives.
   * @throws The reason of the signal once it aborted.
   */
  async function guard<Result>(call: () => Promise<Result>): Promise<Result> {
    signal.throwIfAborted()
    try {
      return await call()
    } finally {
      await waitForSignals()
      signal.throwIfAborted()
    }
  }
  /**
   * Hands on the facts of a unit unless the run was interrupted before they
   * came.
   *
   * @param facts - Final facts of the unit.
   * @param onUnitFacts - Takes them.
   */
  async function handOn<Facts>(
    facts: Facts,
    onUnitFacts: (facts: Facts) => void,
  ): Promise<void> {
    await waitForSignals()
    if (!signal.aborted) {
      onUnitFacts(facts)
    }
  }
  /**
   * Guards the callback for the facts of the units of a run (`handOn`).
   *
   * @param onUnitFacts - Takes the facts of a unit, if given.
   * @returns The guarded callback, if there is one.
   */
  function guardFacts<Facts>(
    onUnitFacts: ((facts: Facts) => void) | undefined,
  ): ((facts: Facts) => void) | undefined {
    return onUnitFacts === undefined ? undefined : (
        facts => {
          void handOn(facts, onUnitFacts)
        }
      )
  }
  return {
    get runBatch(): AdapterSession['runBatch'] {
      return !signal.aborted && session.runBatch === undefined ?
          undefined
        : (plan, onUnitFacts) =>
            guard(() => session.runBatch!(plan, guardFacts(onUnitFacts)))
    },
    get cacheInputs(): (() => Promise<CacheInputs>) | undefined {
      return session.cacheInputs === undefined ?
          undefined
        : () => guard(() => session.cacheInputs!())
    },
    runIsolated: (plan, onUnitFacts) =>
      guard(() => session.runIsolated(plan, guardFacts(onUnitFacts))),
    get diagnostics(): readonly Diagnostic[] | undefined {
      return session.diagnostics
    },
    get version(): undefined | string {
      return session.version
    },
    get workers(): undefined | number {
      return session.workers
    },
    listTestFiles: () => guard(() => session.listTestFiles()),
    dryRun: request => guard(() => session.dryRun(request)),
    close: () => session.close(),
  }
}
