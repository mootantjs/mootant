import { writeFileSync, mkdirSync, rmSync } from 'node:fs'
import { text } from 'node:stream/consumers'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import path from 'node:path'

import { writeProjects } from './write-projects.ts'

/**
 * Root of the repository that has the commits.
 */
const REPOSITORY = path.resolve(import.meta.dirname, '../..')

/**
 * Commit whose `core` folder the lists read, that of v0.7.0. The sources stay
 * the same whatever the builds are, so a change to them does not pass for a
 * change of the list, and the lists of two benches compare too.
 */
const SOURCES = '2ffdfee3b48000cc7373eb4e26c1b9b559efc236'

/**
 * Runs mootant like its bin file and writes the peak memory in KiB to the
 * fourth stream at the end. A flag of Node such as `--import` would do the same
 * but reach the test processes, which take over the flags.
 */
const LAUNCHER = `import { writeSync } from 'node:fs'

process.on('exit', () => {
  writeSync(3, String(process.resourceUsage().maxRSS))
})
await import('./mootant.js')
`

/**
 * Prepares a build of a commit in a folder of its own, with the projects to
 * measure it on.
 *
 * @param checkout - New folder.
 * @param commit - Commit to build.
 * @returns Resolves when the build is ready.
 */
export async function prepareCheckout(
  checkout: string,
  commit: string,
): Promise<void> {
  await extractFiles(checkout, commit)
  await runTool(checkout, 'pnpm', [
    'install',
    '--frozen-lockfile',
    '--ignore-scripts',
    '--prefer-offline',
  ])
  await runTool(checkout, 'pnpm', ['run', 'build'])
  writeFileSync(path.join(checkout, 'bin/bench.js'), LAUNCHER)

  await extractFiles(path.join(checkout, 'bench-sources'), SOURCES, 'core')
  writeFileSync(path.join(checkout, 'bench-sources/package.json'), '{}')
  writeProjects(checkout)
}

/**
 * Runs a tool. Its output shows only in the error when it fails, since both
 * builds are prepared at the same time.
 *
 * @param directory - Working directory.
 * @param tool - Name of the tool.
 * @param flags - Arguments of the tool.
 * @throws {Error} When the tool fails.
 */
async function runTool(
  directory: string,
  tool: string,
  flags: string[],
): Promise<void> {
  let child = spawn(tool, flags, {
    stdio: ['ignore', 'pipe', 'pipe'],
    cwd: directory,
  })
  let [output, errors] = await Promise.all([
    text(child.stdout),
    text(child.stderr),
    once(child, 'close'),
  ])
  if (child.exitCode !== 0) {
    throw new Error(
      `${tool} ${flags[0]} failed in ${directory}:\n${output}${errors}`,
    )
  }
}

/**
 * Extracts files of a commit into a new folder.
 *
 * @param folder - New folder.
 * @param commit - Commit with the files.
 * @param paths - Paths to extract, everything when omitted.
 */
async function extractFiles(
  folder: string,
  commit: string,
  ...paths: string[]
): Promise<void> {
  let archive = `${folder}.tar`
  mkdirSync(folder)
  await runTool(REPOSITORY, 'git', [
    'archive',
    `--output=${archive}`,
    commit,
    ...paths,
  ])
  await runTool(folder, 'tar', ['-xf', archive])
  rmSync(archive)
}
