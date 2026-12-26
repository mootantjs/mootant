import type { Readable } from 'node:stream'

import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'

import { readNodeOptions } from './read-node-options'
import { listFlagValues } from './list-flag-values'
import { LOADER_FLAGS } from './loader-flags'

/**
 * Characters that the error of a probe keeps of each stream the process prints
 * to: the last ones, since the modules it loads first can print without end and
 * a crash prints its error last.
 */
const KEPT_OUTPUT = 4096

/**
 * Runs a Node binary with a script that writes its answer, as JSON, to the file
 * it gets as its last argument, and reads that answer. A file carries it, not
 * the standard output, where the modules the binary loads first can print
 * before and after the answer, replace `console.log` or fill the pipe.
 *
 * @param node - Path or name of the Node binary.
 * @param question - Arguments, environment, answer file and the start of the
 *   error message.
 * @param question.answer - File the script writes its answer to.
 * @param question.flags - Arguments of the binary before that file.
 * @param question.env - Environment variables of the process.
 * @param question.failure - Start of the error message.
 * @returns The answer.
 * @throws {Error} When the binary cannot start, exits with an error or ends
 *   without an answer.
 */
export async function askNode(
  node: string,
  question: {
    env: NodeJS.ProcessEnv
    failure: string
    flags: string[]
    answer: string
  },
): Promise<unknown> {
  let printed = await runNode(node, {
    ...question,
    flags: [...question.flags, question.answer],
  })
  try {
    return JSON.parse(readFileSync(question.answer, 'utf8'))
  } catch {
    throw new Error(
      `${question.failure}: ${describeNoAnswer(printed, question.env['NODE_OPTIONS'])}`,
    )
  }
}

/**
 * Runs a Node binary and gives what it printed. Only the end of each stream is
 * kept (`keepEnd`), so the modules it loads first can print any amount without
 * stopping it or filling memory.
 *
 * @param node - Path or name of the Node binary.
 * @param run - Arguments, environment and the start of the error message.
 * @param run.flags - Arguments of the binary.
 * @param run.env - Environment variables of the process.
 * @param run.failure - Start of the error message.
 * @returns The end of the standard output and then of the standard error of the
 *   process.
 * @throws {Error} When the binary cannot start or exits with an error, with the
 *   end of its standard error, else how it ended or the reason it did not
 *   start.
 */
function runNode(
  node: string,
  run: { env: NodeJS.ProcessEnv; failure: string; flags: string[] },
): Promise<string> {
  return new Promise((resolve, reject) => {
    let child = spawn(node, run.flags, {
      stdio: ['ignore', 'pipe', 'pipe'],
      env: run.env,
    })
    child.on('error', error => {
      reject(new Error(`${run.failure}: ${error.message}`))
    })
    let stdout = keepEnd(child.stdout)
    let stderr = keepEnd(child.stderr)
    child.on('close', (code, signal) => {
      if (code === 0) {
        resolve(`${stdout()}\n${stderr()}`.trim())
      } else {
        let printed = stderr()
        reject(
          new Error(
            `${run.failure}: ${printed === '' ? describeFailure(code, signal) : printed}`,
          ),
        )
      }
    })
  })
}

/**
 * Tells how a Node process that exited without an error gave no answer.
 *
 * @param printed - What the process printed.
 * @param nodeOptions - `NODE_OPTIONS` of the process, whose modules can end it
 *   before its script answers.
 * @returns That it ended without an answer, the modules `NODE_OPTIONS` loads,
 *   to check, when it loads any, and what it printed.
 */
function describeNoAnswer(printed: string, nodeOptions = ''): string {
  let modules = listFlagValues(readNodeOptions(nodeOptions), LOADER_FLAGS)
  let advice =
    modules.length === 0 ?
      ''
    : `; check the modules that NODE_OPTIONS loads: ${modules.join(', ')}`
  return `it ended without an answer${advice}${printed === '' ? '' : `; it printed: ${printed}`}`
}

/**
 * Reads what a process prints to a stream and keeps only its last `KEPT_OUTPUT`
 * characters.
 *
 * @param stream - Standard output or standard error of the process; missing
 *   when `spawn` ran out of file descriptors before it made the streams, and
 *   then the process emits `error` on the next tick.
 * @returns Gives the kept text, trimmed, after `...` when its start was
 *   dropped.
 */
function keepEnd(stream: undefined | Readable): () => string {
  let kept = ''
  stream?.setEncoding('utf8')
  stream?.on('data', (text: string) => {
    kept = `${kept}${text}`.slice(-KEPT_OUTPUT - 1)
  })
  return () => (kept.length > KEPT_OUTPUT ? `...${kept.slice(1)}` : kept).trim()
}

/**
 * Tells how a Node process that printed nothing to its standard error failed.
 *
 * @param code - Exit code, or null when a signal ended the process.
 * @param signal - Signal that ended the process, or null.
 * @returns The signal or exit code that ended the process.
 */
function describeFailure(
  code: number | null,
  signal: NodeJS.Signals | null,
): string {
  return code === null ?
      `it was stopped by ${signal}`
    : `it exited with code ${code}`
}
