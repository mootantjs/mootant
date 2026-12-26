import { spawn } from 'node:child_process'

/**
 * Runs a test command in a folder as a terminal would and stops its whole
 * process group at the time limit. The variables a test runner sets for its own
 * workers stay out.
 *
 * @param directory - Folder to run in.
 * @param words - Binary and its arguments.
 * @param options - Variables and time limit of the run.
 * @param options.timeout - Milliseconds the run may take.
 * @param options.env - Variables the run gets over those of the process; it
 *   runs without one that is undefined.
 * @returns Exit code, null after a signal, or `Timeout` when the run did not
 *   end in time.
 */
export function runByHand(
  directory: string,
  [binary = '', ...words]: string[],
  options: { env?: NodeJS.ProcessEnv; timeout: number },
): Promise<'Timeout' | number | null> {
  let environment = Object.fromEntries(
    Object.entries(process.env).filter(
      ([name]) =>
        !['NODE_TEST_CONTEXT', 'NODE_OPTIONS', 'TEST'].includes(name) &&
        !name.startsWith('VITEST'),
    ),
  )
  let child = spawn(binary, words, {
    env: { ...environment, ...options.env },
    stdio: 'ignore',
    cwd: directory,
    detached: true,
  })
  return new Promise(resolve => {
    let timer = setTimeout(() => {
      process.kill(-child.pid!, 'SIGKILL')
      resolve('Timeout')
    }, options.timeout)
    child.on('exit', code => {
      clearTimeout(timer)
      resolve(code)
    })
  })
}
