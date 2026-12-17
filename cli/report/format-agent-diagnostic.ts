import type { Diagnostic } from '../../types/mutant/diagnostic'

/**
 * Formats a diagnostic for the agent report as the text report prints it to
 * stderr (`printDiagnostics`), with the severity as a word, such as `error:
 * src/a.ts:3:1: Unexpected token [parse-error]`.
 *
 * @param diagnostic - Problem of the run.
 * @returns The diagnostic, with the line breaks of its message.
 */
export function formatAgentDiagnostic(diagnostic: Diagnostic): string {
  let { severity, message, column, line, file, code } = diagnostic
  let where =
    file === null ? '' : (
      `${[file, line, column].filter(part => part !== null).join(':')}: `
    )
  return `${severity}: ${where}${message} [${code}]`
}
