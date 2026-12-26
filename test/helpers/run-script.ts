import { execFile } from 'node:child_process'

import { getCleanEnvironment } from './get-clean-environment'

/**
 * Runs a Node.js script in a directory with the environment of a terminal. The
 * command shims of pnpm set `NODE_PATH`, through which `require` would find the
 * packages of the repository from anywhere, so the script runs without it.
 *
 * @param cwd - Directory to run in.
 * @param words - Path of the script and its arguments.
 * @param variables - Variables the script gets over those of the terminal; it
 *   runs without one that is undefined.
 * @returns What the script printed; rejects when it fails.
 */
export function runScript(
  cwd: string,
  words: string[],
  variables: NodeJS.ProcessEnv = {},
): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      process.execPath,
      words,
      {
        env: { ...getCleanEnvironment(), NODE_PATH: undefined, ...variables },
        cwd,
      },
      (error, stdout, stderr) => {
        if (error === null) {
          resolve(stdout)
        } else {
          reject(new Error(`${words.join(' ')}: ${stderr}`, { cause: error }))
        }
      },
    )
  })
}
