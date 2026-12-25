import { types } from 'node:util'

/**
 * `types.isPromise` as this module loads, which knows a promise also after the
 * code it watches replaced the global `Promise`.
 */
let { isPromise } = types

/**
 * `Reflect.apply` as this module loads.
 */
let { apply } = Reflect

/**
 * Calls a function and runs what to report once it succeeded: with what it
 * returns, with the value of the promise it returns, or with what its callback
 * gets when the last argument is one, which gets the same arguments as without
 * this. A call that fails reports nothing, and its error reaches the code as it
 * would: the promise given back is one that settles as the function's does, so
 * a rejection nobody handles still is one. Reporting never reaches the code it
 * watches.
 *
 * @param call - Calls the function with some arguments.
 * @param parameters - Arguments of the call.
 * @param after - What to report, with what the function gave.
 * @returns What the function returns, or the promise that settles as its own.
 */
export function callThen(
  call: (...values: unknown[]) => unknown,
  parameters: readonly unknown[],
  after: (value: unknown) => void,
): unknown {
  /**
   * Reports, keeping any error away from the code.
   *
   * @param value - What the function gave.
   */
  function report(value: unknown): void {
    try {
      after(value)
    } catch {}
  }
  let callback = parameters.at(-1)
  if (typeof callback === 'function') {
    return call(...parameters.slice(0, -1), (...given: unknown[]) => {
      let [error, value] = given
      if (error === null || error === undefined) {
        report(value)
      }
      return apply(callback, undefined, given) as unknown
    })
  }
  /**
   * Waits for the promise of the function and reports its value.
   *
   * @param promise - What the function gave.
   * @returns The value of the promise; its rejection rejects this too.
   */
  async function settle(promise: Promise<unknown>): Promise<unknown> {
    let value = await promise
    report(value)
    return value
  }
  let result = call(...parameters)
  if (isPromise(result)) {
    return settle(result)
  }
  report(result)
  return result
}
