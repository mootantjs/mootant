import { afterEach, describe, expect, it, vi } from 'vitest'
import { symlink, mkdir, rm } from 'node:fs/promises'
import { setImmediate } from 'node:timers/promises'
import path from 'node:path'

import type { GitRepository } from '../../helpers/create-git-repository'

import { createGitRepository } from '../../helpers/create-git-repository'
import { readChangedLines } from '../../../core/git/read-changed-lines'
import { runGit } from '../../../core/git/run-git'

vi.mock(import('../../../core/git/run-git'), async importOriginal => {
  let actual = await importOriginal()
  return { runGit: vi.fn(actual.runGit) }
})

/**
 * Reading of the changed lines whose git commands the test ends.
 */
interface Reading {
  /**
   * Commands that read the changes, held since they started.
   */
  reads: Map<Read, PromiseWithResolvers<GitOutput>>

  /**
   * Result of `readChangedLines`.
   */
  changes: ReturnType<typeof readChangedLines>
}

/**
 * Output of a git command.
 */
type GitOutput = Awaited<ReturnType<typeof runGit>>

/**
 * What a git command reads of the changes: the patch, the counts that tell
 * binary files, or the untracked files.
 */
type Read = 'untracked' | 'numstat' | 'patch'

/**
 * What the commands print for a renamed file with a changed line, a file that
 * lost its fourth line, a binary file and a new file.
 */
const OUTPUTS: Record<Read, string> = {
  patch: [
    'diff --git a/src/old.ts b/src/renamed.ts',
    'similarity index 90%',
    'rename from src/old.ts',
    'rename to src/renamed.ts',
    '--- a/src/old.ts',
    '+++ b/src/renamed.ts',
    '@@ -19 +19 @@ line 18',
    '-line 19',
    '+changed',
    'diff --git a/src/shorter.ts b/src/shorter.ts',
    '--- a/src/shorter.ts',
    '+++ b/src/shorter.ts',
    '@@ -4 +3,0 @@ line 3',
    '-line 4',
    'diff --git a/src/binary.ts b/src/binary.ts',
    'Binary files a/src/binary.ts and b/src/binary.ts differ',
    '',
  ].join('\n'),
  numstat: [
    '1\t1\t',
    'src/old.ts',
    'src/renamed.ts',
    '0\t1\tsrc/shorter.ts',
    '-\t-\tsrc/binary.ts',
    '',
  ].join('\0'),
  untracked: 'src/new.ts\0',
}

/**
 * Repository of the running test.
 */
let repository: GitRepository | null = null

/**
 * Starts to read the changed lines of a new repository. The commands that look
 * up the revision run, and those that read the changes are held.
 *
 * @returns The reading, once the first of the held commands started.
 */
async function startReading(): Promise<Reading> {
  let { root } = await createCommittedRepository()
  let actual = vi.mocked(runGit).getMockImplementation()!
  let reads: Reading['reads'] = new Map()
  let started = Promise.withResolvers<undefined>()
  vi.mocked(runGit).mockImplementation((gitArguments, cwd) => {
    let name = getRead(gitArguments)
    if (name === null) {
      return actual(gitArguments, cwd)
    }
    let held = Promise.withResolvers<GitOutput>()
    reads.set(name, held)
    started.resolve(undefined)
    return held.promise
  })
  let changes = readChangedLines(root, 'HEAD')
  await Promise.race([started.promise, changes])
  return { changes, reads }
}

/**
 * Ends the held commands, the first two at the same moment and the last one
 * after a check that the reading still waits for it.
 *
 * @param reading - Reading whose commands to end.
 * @param order - Commands in the order they end.
 * @param failed - Commands that fail.
 */
async function endReads(
  { changes, reads }: Reading,
  order: readonly [Read, Read, Read],
  failed: readonly Read[] = [],
): Promise<void> {
  /**
   * Ends one command.
   *
   * @param name - What the command reads.
   */
  function end(name: Read): void {
    reads
      .get(name)!
      .resolve(
        failed.includes(name) ?
          { stderr: `fatal: ${name}\n`, stdout: '', code: 128 }
        : { stdout: OUTPUTS[name], stderr: '', code: 0 },
      )
  }
  end(order[0])
  end(order[1])
  await expect(Promise.race([changes, setImmediate('running')])).resolves.toBe(
    'running',
  )
  end(order[2])
}

/**
 * Reads the changed lines with sorted line lists.
 *
 * @param directory - Directory inside the repository.
 * @param revision - Revision to compare with, such as `main`.
 * @returns Base and sorted lines by path relative to the repository.
 */
async function read(
  directory: string,
  revision: string,
): Promise<{ files: Record<string, number[] | 'all'>; base: string }> {
  let { files, base } = await readChangedLines(directory, revision)
  return {
    files: Object.fromEntries(
      [...files].map(([file, lines]) => [
        path.relative(repository!.root, file),
        lines === 'all' ? 'all' : [...lines].toSorted((a, b) => a - b),
      ]),
    ),
    base,
  }
}

/**
 * Creates the repository of the running test with one commit.
 *
 * @returns The repository, with helpers to write files and run git.
 */
async function createCommittedRepository(): Promise<GitRepository> {
  repository = await createGitRepository()
  await repository.write('a.ts', 'let a = 1\n')
  repository.git('add', '.')
  repository.git('commit', '--quiet', '-m', 'base')
  return repository
}

/**
 * Lines of a numbered file: `line 1` to `line <count>`.
 *
 * @param count - Number of lines.
 * @param changes - Replaced lines by number.
 * @returns Text with a final line break.
 */
function createLines(
  count: number,
  changes: Record<number, string> = {},
): string {
  return Array.from(
    { length: count },
    (_value, index) => `${changes[index + 1] ?? `line ${index + 1}`}\n`,
  ).join('')
}

/**
 * Tells what a git command reads of the changes.
 *
 * @param gitArguments - Arguments after `git`.
 * @returns What it reads, or null for a command that looks up the revision.
 */
function getRead([command, option]: string[]): Read | null {
  if (command === 'diff') {
    return option === '--numstat' ? 'numstat' : 'patch'
  }
  return command === 'ls-files' ? 'untracked' : null
}

describe('readChangedLines', () => {
  afterEach(async () => {
    vi.mocked(runGit).mockReset()
    await repository?.remove()
    repository = null
  })

  it('reads committed, staged, unstaged and untracked changes against the merge base', async () => {
    repository = await createGitRepository()
    let { write, root, git } = repository
    await write('.gitignore', 'dist\n')
    await write('src/committed.ts', createLines(5))
    await write('src/staged.ts', createLines(5))
    await write('src/unstaged.ts', createLines(5))
    await write('src/deleted.ts', createLines(5))
    await write('src/old name.ts', createLines(20))
    await write('src/same.ts', createLines(3))
    await write('src/binary.ts', 'let a = 1 // \0\n')
    await write('src/vendor.js', createLines(3))
    await write('.gitattributes', 'src/vendor.js -diff\n')
    git('add', '.')
    git('commit', '--quiet', '-m', 'base')
    let base = git('rev-parse', 'HEAD').trim()
    git('switch', '--quiet', '-c', 'feature')
    await write('src/committed.ts', createLines(5, { 2: 'changed' }))
    await write('src/binary.ts', 'let a = 2 // \0\n')
    git('commit', '--quiet', '-am', 'feature')
    git('switch', '--quiet', 'main')
    await write('src/same.ts', createLines(3, { 1: 'on main' }))
    git('commit', '--quiet', '-am', 'main')
    git('switch', '--quiet', 'feature')
    await write('src/staged.ts', createLines(4, { 4: 'line 5' }))
    git('add', 'src/staged.ts')
    await write('src/unstaged.ts', createLines(5, { 1: 'first', 5: 'last' }))
    await rm(path.join(root, 'src/deleted.ts'))
    git('mv', 'src/old name.ts', 'src/new name.ts')
    await write('src/new name.ts', createLines(20, { 19: 'renamed' }))
    await write('src/vendor.js', createLines(3, { 2: 'vendored' }))
    await write('src/untracked.ts', 'let a = 1\n')
    await write('dist/ignored.js', 'let a = 1\n')
    /* Cspell:disable-next-line */
    git('config', 'diff.noprefix', 'true')
    git('config', 'diff.relative', 'true')
    git('config', 'diff.interHunkContext', '10')
    git('config', 'color.ui', 'always')
    git('config', 'diff.renames', 'false')
    await mkdir(path.join(root, 'packages/app'), { recursive: true })

    await expect(
      read(path.join(root, 'packages/app'), 'main'),
    ).resolves.toStrictEqual({
      files: {
        'src/unstaged.ts': [1, 5],
        'src/untracked.ts': 'all',
        'src/new name.ts': [19],
        'src/committed.ts': [2],
        'src/staged.ts': [3, 4],
        'src/binary.ts': 'all',
        'src/vendor.js': 'all',
      },
      base,
    })
  })

  it('resolves paths through linked directories, and keeps broken links as they are', async () => {
    repository = await createGitRepository()
    let { write, root, git } = repository
    await write('real/a.ts', 'let a = 1\n')
    await symlink('real', path.join(root, 'linked'))
    git('add', '.')
    git('commit', '--quiet', '-m', 'base')
    await write('real/a.ts', 'let a = 2\n')
    await symlink('missing.ts', path.join(root, 'broken.ts'))

    await expect(read(root, 'HEAD')).resolves.toStrictEqual({
      files: { 'broken.ts': 'all', 'real/a.ts': [1] },
      base: git('rev-parse', 'HEAD').trim(),
    })
  })

  it('counts a changed file whole when an untracked link leads to it', async () => {
    let { write, root, git } = await createCommittedRepository()
    await write('a.ts', 'let a = 2\n')
    await symlink('a.ts', path.join(root, 'link.ts'))

    await expect(read(root, 'HEAD')).resolves.toStrictEqual({
      base: git('rev-parse', 'HEAD').trim(),
      files: { 'a.ts': 'all' },
    })
  })

  it.each<[Read, Read, Read]>([
    ['patch', 'numstat', 'untracked'],
    ['untracked', 'numstat', 'patch'],
    ['numstat', 'untracked', 'patch'],
  ])(
    'reads the changes at the same time after the merge base, and gives the same files when the commands end as %s, %s, %s',
    async (...order) => {
      let reading = await startReading()

      expect(
        vi
          .mocked(runGit)
          .mock.calls.map(([[command]]) => command)
          .slice(-4),
      ).toStrictEqual(['merge-base', 'diff', 'diff', 'ls-files'])

      await endReads(reading, order)

      let { root, git } = repository!
      let { files, base } = await reading.changes
      expect([...files]).toStrictEqual([
        [path.join(root, 'src/renamed.ts'), new Set([19])],
        [path.join(root, 'src/shorter.ts'), new Set([3, 4])],
        [path.join(root, 'src/binary.ts'), 'all'],
        [path.join(root, 'src/new.ts'), 'all'],
      ])
      expect(base).toBe(git('rev-parse', 'HEAD').trim())
    },
  )

  it('fails with what git printed when a command fails', async () => {
    let { root } = await createCommittedRepository()
    let actual = vi.mocked(runGit).getMockImplementation()!
    vi.mocked(runGit).mockImplementation((gitArguments, cwd) =>
      gitArguments[0] === 'ls-files' ?
        Promise.resolve({
          stderr: 'fatal: broken index\n',
          stdout: '',
          code: 128,
        })
      : actual(gitArguments, cwd),
    )

    await expect(readChangedLines(root, 'HEAD')).rejects.toThrow(
      '--since: git ls-files failed: fatal: broken index',
    )
  })

  it.each<{ order: [Read, Read, Read]; failed: Read[]; first: Read }>([
    {
      failed: ['patch', 'numstat', 'untracked'],
      order: ['untracked', 'numstat', 'patch'],
      first: 'patch',
    },
    {
      order: ['patch', 'untracked', 'numstat'],
      failed: ['patch', 'untracked'],
      first: 'patch',
    },
    {
      order: ['untracked', 'numstat', 'patch'],
      failed: ['numstat', 'untracked'],
      first: 'numstat',
    },
  ])(
    'waits for every command, then fails with the error of $first when $failed fail and end as $order',
    async ({ failed, order, first }) => {
      let reading = await startReading()

      await endReads(reading, order, failed)

      await expect(reading.changes).rejects.toThrow(
        new Error(`--since: git diff failed: fatal: ${first}`),
      )
    },
  )
})
