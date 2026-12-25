import type { BunCommand } from './types/bun-command'

import { readSimpleCommand } from '../shared/read-simple-command'
import { VALUE_FLAGS } from './value-flags'

/**
 * Reads one simple command of a script as a call of `bun test`, as both the
 * start (`findBunCommand`) and the detection (`scoreBun`) read it: past what
 * comes before the binary (`readSimpleCommand`), the binary is `bun` and the
 * first word after it without a dash is `test`, and not the value of a flag, as
 * in `bun --cwd test server.ts`. Bun does the same in `bun --cwd app test`,
 * where it runs the script `test`. Only where that value itself spells a
 * command, as in `bun --cwd test test`, does Bun run the tests, and no call is
 * read there. A `~` and the variables in the path of the binary give what the
 * shell makes of them, from the environment of mootant and what the script
 * exports before: those that the command itself sets are for Bun.
 *
 * @param words - Words of the simple command, with what they keep marked.
 * @param exported - `NAME=value` words of each `export` before it.
 * @returns The call with the words after Bun still marked, or null when the
 *   words run something else.
 */
export function readBunCall(
  words: readonly string[],
  exported: readonly (readonly string[])[],
): BunCommand | null {
  let command = readSimpleCommand(words, exported)
  if (command?.name !== 'bun') {
    return null
  }
  let { diagnostics, binary, rest, env } = command
  let index = rest.findIndex(word => !word.startsWith('-'))
  if (rest[index] !== 'test' || VALUE_FLAGS.has(rest[index - 1]!)) {
    return null
  }
  /**
   * The shell expands a path like the value of a variable.
   */
  let path = `BUN=${binary.replace(/^~(?=\/)/u, '$$HOME')}`
  return {
    binary: readSimpleCommand([path, 'bun'], exported)!.env['BUN']!,
    before: rest.slice(0, index),
    after: rest.slice(index + 1),
    diagnostics,
    env,
  }
}
