import { getTextStyle } from './terminal/get-text-style'
import { parseArguments } from './parse-arguments'
import { version } from '../package.json'

export { ensureExit } from './ensure-exit'

/**
 * Run the CLI. The code of a command loads after the arguments choose it, so
 * the help text, the version and an invalid argument do not wait for it.
 *
 * @returns Promise that settles when the command has printed its output.
 */
export async function run(): Promise<void> {
  let parsed = parseArguments(process.argv.slice(2), version)

  if (parsed.kind === 'error') {
    let { colors } = getTextStyle(process.stderr)
    console.error(`${colors.red('Error:')} ${parsed.message}`)
    process.exitCode = 1
    return
  }

  if (parsed.kind === 'list') {
    let { runList } = await import('./run-list')
    return runList(parsed.options)
  }

  if (parsed.kind === 'run') {
    let { runMutation } = await import('./run-mutation')
    return runMutation(parsed.options)
  }

  console.info(parsed.text)
}
