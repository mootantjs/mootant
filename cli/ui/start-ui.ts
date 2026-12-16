import { randomBytes } from 'node:crypto'
import path from 'node:path'

import type { RunOutcome } from '../../types/cli/run-outcome'
import type { RunResult } from '../../types/run/run-result'
import type { RunScope } from '../../types/cli/run-scope'
import type { LiveRun } from '../../types/cli/live-run'
import type { RunOptions } from '../parse-arguments'

import { unpackRunReport } from '../html/client/unpack-run-report'
import { formatRecheckCommand } from '../format-recheck-command'
import { createRunController } from './create-run-controller'
import { buildPageReport } from '../html/build-page-report'
import { getTextStyle } from '../terminal/get-text-style'
import { listenOnFreePort } from './listen-on-free-port'
import { formatCommand } from '../report/format-command'
import { readCommandPaths } from './read-command-paths'
import { resolveRunScope } from './resolve-run-scope'
import { createEventHub } from './create-event-hub'
import { createUiServer } from './create-ui-server'
import { mergeRunResult } from './merge-run-result'
import { openBrowser } from './open-browser'

/**
 * Signals that end the session: a closed terminal, Ctrl+C and a request to
 * stop.
 */
const SIGNALS: NodeJS.Signals[] = ['SIGHUP', 'SIGINT', 'SIGTERM']

/**
 * Serves the page of `mootant run --ui` and runs the mutants it asks for. The
 * mutants of the command line are listed first, with no test run, so the page
 * shows every file of the paths; then the server listens on a free port of
 * `127.0.0.1`, its address goes to stderr, and the browser opens it unless `CI`
 * is set. Nothing runs until the page asks: the scope of the command line, a
 * folder or a file of the page, or a mutant to check again, one at a time, each
 * printed in the terminal as a run of the command line is. The page shows the
 * result of the session: a run of the whole scope replaces it, a run of folders
 * and files or of single mutants replaces what it ran (`mergeRunResult`), and
 * the rest stays. The first SIGHUP, SIGINT or SIGTERM closes the server and its
 * connections; during a run, the watch of that run ends the process by the
 * signal after its cleanup (`watchInterrupts`), as without `--ui`; otherwise
 * the session ends once a run that prints its report is done, and the exit code
 * stays the one the runs set. A second signal finds no listener of the session
 * and ends the process. Before the first run that ends with a result, the page
 * shows no threshold, which a listing without verdicts would pass.
 *
 * @param options - Options of the command line.
 * @param list - Lists the mutants of the command line, with no test run.
 * @param run - Runs the mutants once, with what the page asks over the options
 *   of the command line.
 * @throws Error - When the mutants cannot be listed or the server cannot
 *   listen.
 */
export async function startUi(
  options: RunOptions,
  list: () => Promise<RunResult>,
  run: (scope: RunScope, live: LiveRun) => Promise<RunOutcome>,
): Promise<void> {
  let { formatUiPage } = await import('../html/format-ui-page')
  let session: RunResult = { ...(await list()), threshold: null }
  let commands = await readCommandPaths(options, process.cwd())
  let command = formatCommand('run', options)
  let meta = {
    command: `${command}${options.html ? ' --html' : ''} --ui`,
    recheck: formatRecheckCommand(options),
  }
  let report = buildPageReport(session, meta)
  let token = randomBytes(32).toString('hex')
  let hub = createEventHub()
  let runs = createRunController(hub)
  let page = { number: -1, html: '' }
  /**
   * Runs what the page asked for and takes its result into the session.
   *
   * @param scope - Paths or mutants over the options of the command line.
   * @param live - Controller and listener of the run.
   * @returns How the run ended.
   */
  async function runSession(
    scope: RunScope,
    live: LiveRun,
  ): Promise<RunOutcome> {
    let outcome = await run(scope, live)
    if (outcome.kind === 'done') {
      if ((scope.mutantIds ?? options.mutantIds).length > 0) {
        session = mergeRunResult(session, outcome.result, null)
      } else if (scope.paths) {
        session = mergeRunResult(
          session,
          outcome.result,
          scope.paths.map(entry => path.resolve(process.cwd(), entry)),
        )
      } else {
        session = outcome.result
      }
      report = buildPageReport(session, meta)
    }
    return outcome
  }
  let server = createUiServer({
    run(body) {
      let resolved = resolveRunScope(body, {
        files: session.files,
        cwd: process.cwd(),
        commands,
      })
      if ('message' in resolved) {
        return { message: resolved.message, status: 400 }
      }
      let { scope } = resolved
      let started = runs.start(
        formatCommand('run', { ...options, ...scope }),
        live => runSession(scope, live),
      )
      return started ?
          { message: null, status: 202 }
        : { message: 'A run is going; stop it first.', status: 409 }
    },
    page() {
      let number = runs.report()
      if (page.number !== number) {
        page = {
          html: formatUiPage(report, { report: number, command, token }),
          number,
        }
      }
      return page.html
    },
    stop() {
      return runs.stop() ?
          { message: null, status: 202 }
        : { message: 'No run is going.', status: 409 }
    },
    events(response) {
      hub.add(response, runs.first())
    },
    report: () => JSON.stringify(unpackRunReport(report)),
    token,
  })
  let port: number
  try {
    port = await listenOnFreePort(server)
  } catch (error) {
    hub.close()
    throw error
  }
  let url = `http://127.0.0.1:${port}/`
  console.error(`${getTextStyle(process.stderr).colors.gray('ui:')} ${url}`)
  if (!process.env['CI']) {
    openBrowser(url)
  }
  await new Promise<void>(resolve => {
    /**
     * Closes the server and its connections on the first signal.
     */
    function close(): void {
      for (let signal of SIGNALS) {
        process.off(signal, close)
      }
      hub.close()
      server.close()
      server.closeAllConnections()
      resolve()
    }
    for (let signal of SIGNALS) {
      process.on(signal, close)
    }
  })
  await runs.settled()
}
