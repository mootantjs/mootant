import { realpath, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { vi } from 'vitest'

import type { BunAdapterOptions } from '../../adapters/bun/types/bun-adapter-options'
import type { AdapterSession } from '../../types/adapter/adapter-session'
import type { AdapterContext } from '../../types/adapter/adapter-context'
import type { SwitchedFile } from '../../types/adapter/switched-file'

import { bunAdapter } from '../../adapters/bun/index'
import { getBunBinary } from './get-bun-binary'
import { writePackage } from './write-package'

/**
 * Variables that must not reach a project's Bun (`clearVariables`).
 */
const CLEARED_VARIABLES =
  /^(?:BUN_.*|CI|CONTINUOUS_INTEGRATION|FORCE_COLOR|NODE_ENV|NODE_OPTIONS|NODE_PATH|SCREWDRIVER|TEST|npm_.*)$|^VITEST/u

/**
 * What a test file of the Bun adapter uses to write projects and start sessions
 * in a test, and to clean up after it.
 */
interface BunScope {
  /**
   * Writes a project for the current test.
   *
   * @param files - Contents of its files by path, next to a `package.json`
   *   whose test script is `bun test`.
   * @param manifest - Fields of its `package.json`, when not that script.
   * @returns Real path of its root.
   */
  createProject(
    files: Record<string, string>,
    manifest?: Record<string, unknown>,
  ): Promise<string>

  /**
   * Starts a real session on a project, closing it after the test.
   *
   * @param root - Root of the project.
   * @param setup - Options of the adapter, and what differs from a context with
   *   two test files at once.
   * @returns The session, its work directory, the files it reads, what it
   *   wrote, and the units that ended.
   */
  start(root: string, setup?: SessionSetup): Promise<StartedSession>

  /**
   * Closes the sessions of the current test and removes its directories.
   */
  cleanUp(): Promise<void>

  /**
   * Clears the variables that must not reach a project's Bun and puts the Bun
   * of the tests first in `PATH`.
   */
  clearVariables(): void

  /**
   * Directories of the current test, removed after it.
   */
  directories: string[]
}

/**
 * A real session on a project, started by `start`.
 */
interface StartedSession {
  /**
   * What the session wrote, with the test file it wrote it for.
   */
  output: { file: string | null; text: string }[]

  /**
   * Adapter session the test drives.
   */
  session: AdapterSession

  /**
   * Number of units that ended.
   */
  ends: { count: number }

  /**
   * Work directory of the session, removed after the test.
   */
  workDirectory: string

  /**
   * Files the session reads.
   */
  files: SwitchedFile[]
}

/**
 * How `start` starts a session: the options of the adapter, with what differs
 * from its usual context.
 */
interface SessionSetup extends BunAdapterOptions {
  /**
   * Fields of the context.
   */
  context?: Partial<AdapterContext>
}

/**
 * Creates what a test file of the Bun adapter shares between its tests: the
 * projects and the sessions of the current test, and their cleanup.
 *
 * @returns Functions and lists of the current test.
 */
export function createBunScope(): BunScope {
  /**
   * Directories of the current test, removed after it.
   */
  let directories: string[] = []

  /**
   * Sessions of the current test, closed after it.
   */
  let closes: (() => Promise<unknown>)[] = []

  /**
   * Starts a real session on a project, closing it after the test.
   *
   * @param root - Root of the project.
   * @param setup - Options of the adapter, and what differs from a context with
   *   two test files at once.
   * @returns The session, its work directory, the files it reads, what it
   *   wrote, and the units that ended.
   */
  async function start(
    root: string,
    setup: SessionSetup = {},
  ): Promise<StartedSession> {
    let { context, ...options } = setup
    let workDirectory = await mkdtemp(path.join(tmpdir(), 'mootant-work-'))
    directories.push(workDirectory)
    let output: { file: string | null; text: string }[] = []
    let files: SwitchedFile[] = []
    let ends = { count: 0 }
    let session = await bunAdapter(options).start({
      onOutput: (text, file) => {
        output.push({ file, text })
      },
      onUnitEnd: () => {
        ends.count += 1
      },
      concurrency: 2,
      workDirectory,
      files,
      root,
      ...context,
    })
    closes.push(session.close)
    return { workDirectory, session, output, files, ends }
  }

  /**
   * Closes the sessions of the current test and removes its directories.
   */
  async function cleanUp(): Promise<void> {
    await Promise.all(closes.map(close => close()))
    /* Cspell:disable-next-line */
    vi.unstubAllEnvs()
    await Promise.all(
      directories.map(directory =>
        rm(directory, { recursive: true, force: true }),
      ),
    )
    closes.length = 0
    directories.length = 0
  }

  /**
   * Clears what must not reach a project's Bun: Bun's own variables, those of
   * the package manager that runs the tests, Vitest's, `NODE_ENV`, which Vitest
   * sets, `CI` and the colors of the terminal; then puts the Bun of the tests
   * before the system's folders in `PATH`.
   */
  function clearVariables(): void {
    for (let name of Object.keys(process.env)) {
      if (CLEARED_VARIABLES.test(name)) {
        vi.stubEnv(name, undefined)
      }
    }
    vi.stubEnv('NO_COLOR', '1')
    vi.stubEnv(
      'PATH',
      [path.dirname(getBunBinary()), '/usr/bin', '/bin', '/usr/sbin'].join(
        path.delimiter,
      ),
    )
  }

  /**
   * Writes a project for the current test.
   *
   * @param files - Contents of its files by path, next to a `package.json`
   *   whose test script is `bun test`.
   * @param manifest - Fields of its `package.json`, when not that script.
   * @returns Real path of its root.
   */
  async function createProject(
    files: Record<string, string>,
    manifest: Record<string, unknown> = { scripts: { test: 'bun test' } },
  ): Promise<string> {
    let root = await realpath(
      await mkdtemp(path.join(tmpdir(), 'mootant-bun-')),
    )
    directories.push(root)
    await writePackage(root, manifest, files)
    return root
  }

  return { clearVariables, createProject, directories, cleanUp, start }
}
