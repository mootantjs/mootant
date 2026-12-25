import { stripVTControlCharacters } from 'node:util'

import type { BunErrors } from './types/bun-errors'

import { REACHED_MARKER } from './reached-marker'

/**
 * Character that begins the code of a color.
 */
const ESCAPE = '\u{1B}'

/**
 * Cross that Bun puts before a failed test when it prints colors.
 */
const CROSS = '\u{2717}'

/**
 * The cross with the codes that Bun puts around it, since projects print
 * crosses too, red ones among them.
 */
const RED_CROSS = `${ESCAPE}[0m${ESCAPE}[31m${CROSS}${ESCAPE}[0m`

/**
 * What Bun prints before a failed test without colors.
 */
const FAILED = '(fail) '

/**
 * Heading of an error outside tests.
 */
const OUTSIDE = 'Unhandled error between tests'

/**
 * Heading of a failure. It can stand behind text that the code printed without
 * a line break.
 */
const HEADING = /\(fail\) |Unhandled error between tests/gu

/**
 * Line with which Bun names an error: it writes `error` for the class `Error`
 * and for errors of its own, the name of another class or the code of an error,
 * such as `ENOENT`, as it is, and `panic` for a crash.
 */
const ERROR_LINE =
  /^(?:error|[A-Z]\w*Error|E[\dA-Z]+|panic\([^)]*\)): (?<text>.*)$/mu

/**
 * Reads what Bun printed about failures. It prints each one as it happens, in
 * the order of its report, so their places before and after the marker of the
 * reach (`printReachedMarker`) tell which came first, also for a suite hook or
 * an error outside tests, of which there is no record.
 *
 * @param printed - Standard error of the process, whole or cut at its end.
 * @returns Its failures, counted, and its messages.
 */
export function readBunErrors(printed: string): BunErrors {
  let text = stripVTControlCharacters(printed.replaceAll(RED_CROSS, FAILED))
  let [before = ''] = text.split(REACHED_MARKER, 1)
  let [, after] = text.split(OUTSIDE, 2)
  return {
    outside:
      after === undefined ? null : (
        (ERROR_LINE.exec(after)?.groups!['text'] ?? 'Bun names no error.')
      ),
    reason: ERROR_LINE.exec(text)?.[0] ?? null,
    early: before.match(HEADING)?.length ?? 0,
    count: text.match(HEADING)?.length ?? 0,
  }
}
