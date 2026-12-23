import type { AdapterContext } from '../../types/adapter/adapter-context'

import { listPlainMembers } from '../../core/cache/list-plain-members'
import { isPlainData } from '../../core/cache/is-plain-data'

/**
 * Binds the options of a built-in adapter to its members. Each call takes a
 * copy of the options as they are then, so no later change of them reaches a
 * session that runs, and a wrapper may change what `getSessionSettings` told.
 * Options that are not plain data (`isPlainData`), such as ones with a
 * function, go to the session as they are, and `getSessionSettings` cannot tell
 * them. Nor can it once `start` is not the one made here, as in `{ ...adapter,
 * start }`, which takes `getSessionSettings` along: only the one who wrote the
 * new `start` knows what it adds. It then gives an object that holds undefined
 * rather than undefined, which a wrapper that spreads the answer into its own
 * would lose.
 *
 * @param options - Options given to the factory of the adapter.
 * @param startSession - Starts a session with the options.
 * @returns The members of the adapter that depend on its options.
 */
export function bindOptions<Options extends object, Session>(
  options: Options,
  startSession: (context: AdapterContext, options: Options) => Promise<Session>,
): {
  start(context: AdapterContext): Promise<Session>
  getSessionSettings(): unknown
} {
  /**
   * Copies the options as they are now, by way of the JSON text that the key of
   * a saved dry run is made of, so a session runs with just what the key tells.
   * The text has no options set to undefined, which every built-in adapter
   * reads as left out.
   *
   * @returns The copy, or undefined for options that are not plain data.
   */
  function copyOptions(): undefined | Options {
    let values = listPlainMembers(options)
    if (!values?.every(value => value === undefined || isPlainData(value))) {
      return undefined
    }
    let text = JSON.stringify(options)
    return JSON.parse(text) as Options
  }
  /**
   * Starts a session with the options.
   *
   * @param context - Context of the session.
   * @returns The session.
   */
  function start(context: AdapterContext): Promise<Session> {
    return startSession(context, copyOptions() ?? options)
  }
  return {
    getSessionSettings(this: { start?: unknown } | undefined) {
      let copy = this?.start === start ? copyOptions() : undefined
      return copy ?? { options: undefined }
    },
    start,
  }
}
