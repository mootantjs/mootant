/**
 * Formats a workflow command of GitHub Actions, such as `::warning
 * file=src/cart.ts,line=3,title=Mootant::text`: the properties in the given
 * order, then the message, both escaped as the runner reads them back, so a
 * line break or `%` stays in the text: in the message `%`, carriage returns and
 * line feeds, in properties also `:` and `,`.
 *
 * @param command - Command: an annotation of one level.
 * @param properties - Names and values of the properties, at least the title.
 * @param message - Text of the annotation, which may span lines.
 * @returns The command on one line.
 */
export function formatWorkflowCommand(
  command: 'warning' | 'notice' | 'error',
  properties: [name: string, value: number | string][],
  message: string,
): string {
  let list = properties
    .map(([name, value]) => `${name}=${escapeProperty(String(value))}`)
    .join(',')
  return `::${command} ${list}::${escapeData(message)}`
}

/**
 * Escapes the message of a workflow command.
 *
 * @param text - Text as it should show.
 * @returns Text with `%`, carriage returns and line feeds escaped.
 */
function escapeData(text: string): string {
  return text
    .replaceAll('%', '%25')
    .replaceAll('\r', '%0D')
    .replaceAll('\n', '%0A')
}

/**
 * Escapes the value of a property of a workflow command.
 *
 * @param text - Value as it should show.
 * @returns Value with `%`, line breaks, `:` and `,` escaped.
 */
function escapeProperty(text: string): string {
  return escapeData(text).replaceAll(':', '%3A').replaceAll(',', '%2C')
}
