import type { CheckedText } from './create-type-checker'

/**
 * Code of the error of a `@ts-expect-error` comment over a line without an
 * error, as a mutant that fixes or drops the line leaves it. No option turns it
 * off, so the type check leaves it out, as it does the checks of
 * `COMPILER_OVERRIDES`.
 */
const UNUSED_DIRECTIVE = 2578

/**
 * Code of the error over code that is never reached, such as the branch a
 * mutant that forces a test to `true` or `false` cuts off. TypeScript still
 * checks such code, with types the forced test no longer narrows, so the type
 * check tells the errors inside this one apart (`CheckedText`).
 */
const UNREACHABLE_CODE = 7027

/**
 * Error of TypeScript in a file, or in a configuration, where it may have no
 * place.
 */
interface CompilerError {
  /**
   * Message, whose first line says what is wrong.
   */
  message: string

  /**
   * Offset where the code of the error starts.
   */
  start: number

  /**
   * Number of the error, without `TS`.
   */
  code: number

  /**
   * Offset where the code of the error ends.
   */
  end: number
}

/**
 * Lists errors of TypeScript as `CheckedText` does, without that of an unused
 * `@ts-expect-error` comment (`UNUSED_DIRECTIVE`) and that over code that is
 * never reached (`UNREACHABLE_CODE`), and tells those in such code apart.
 *
 * @param found - Errors of a file or of the configuration.
 * @returns The errors, and those of them in code that is reached.
 */
export function listTypeErrors(
  found: CompilerError[],
): Pick<CheckedText, 'reached' | 'errors'> {
  let unreachable = found.filter(({ code }) => code === UNREACHABLE_CODE)
  let errors = found.filter(
    ({ code }) => code !== UNUSED_DIRECTIVE && code !== UNREACHABLE_CODE,
  )
  return {
    reached: errors
      .filter(({ start }) =>
        unreachable.every(code => start < code.start || start >= code.end),
      )
      .map(renderError),
    errors: errors.map(renderError),
  }
}

/**
 * Renders an error as `TS<code>: <first line of the message>`.
 *
 * @param error - Error to render.
 * @returns The rendered error.
 */
function renderError(error: CompilerError): string {
  let [line] = error.message.split('\n', 1)
  return `TS${error.code}: ${line}`
}
