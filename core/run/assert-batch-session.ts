import type {
  AdapterSession,
  BatchSession,
} from '../../types/adapter/adapter-session'

/**
 * Checks that a session runs batch plans, as every session of an adapter with
 * batch mode has to. The types already ask for it (`BatchAdapter`), but nothing
 * checks them in an adapter written in JavaScript.
 *
 * @param session - Session the adapter started, or undefined when it gave none.
 * @param name - Name of the adapter, for the message.
 * @throws TypeError - When the session has no `runBatch` function.
 */
export function assertBatchSession(
  session: AdapterSession | undefined,
  name: string,
): asserts session is BatchSession {
  if (typeof session?.runBatch !== 'function') {
    throw new TypeError(
      `The test runner adapter "${name}" is invalid: "batch" is true, so its session must have a "runBatch" function.`,
    )
  }
}
