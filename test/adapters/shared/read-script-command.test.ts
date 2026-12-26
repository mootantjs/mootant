import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { writeFile, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { readScriptCommand } from '../../../adapters/shared/read-script-command'
import { KEPT } from '../../../adapters/shared/kept'

/**
 * Temporary project of the current test.
 */
let root = ''

/**
 * Takes a command of a runner called `run`.
 *
 * @param words - Words of the command.
 * @param exported - Words of each `export` before it.
 * @returns What it runs, or null for another command.
 */
function read(
  words: readonly string[],
  exported: readonly (readonly string[])[],
): { exported: readonly (readonly string[])[]; args: string[] } | null {
  let [name, ...rest] = words
  return name === 'run' ? { args: rest, exported } : null
}

describe('readScriptCommand', () => {
  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'mootant-script-'))
    await writeFile(path.join(root, 'b.js'), '')
    await writeFile(path.join(root, 'a.js'), '')
  })

  afterEach(async () => {
    await rm(root, { recursive: true, force: true })
  })

  it('reads the first command it takes with the words that the shell makes of its globs', async () => {
    let sources = [
      'lint *.js',
      "export A=1 && lint && run --skip *.js '*.js' && run last",
      'run other',
    ]

    await expect(
      readScriptCommand(sources, read, { shell: 'sh', root }),
    ).resolves.toStrictEqual({
      args: ['--skip', 'a.js', 'b.js', `${KEPT}*.js`],
      exported: [['A=1']],
    })
    await expect(
      readScriptCommand(sources, read, { shell: 'cmd.exe', root }),
    ).resolves.toStrictEqual({
      args: ['--skip', '*.js', `${KEPT}*.js`],
      exported: [['A=1']],
    })
  })

  it('takes the commands of the lines in order, and hands the exports of a line to no other line', async () => {
    let sources = ['export A=1', 'export B=$A; run "$A" \'$B\'', 'run last']

    await expect(
      readScriptCommand(sources, read, { shell: 'sh', root }),
    ).resolves.toStrictEqual({
      args: ['$A', `${KEPT}$B`],
      exported: [['B=$A']],
    })
  })

  it('gives null when it takes no command', async () => {
    let taken = vi.fn(read)

    await expect(
      readScriptCommand(['lint *.js', ''], taken, { shell: 'sh', root }),
    ).resolves.toBeNull()
    expect(taken).toHaveBeenCalledExactlyOnceWith(['lint', '*.js'], [])
  })
})
