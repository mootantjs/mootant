import { beforeEach, afterEach, describe, expect, it } from 'vitest'
import { writeFile, mkdtemp, mkdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { expandWords } from '../../../adapters/shared/expand-words'
import { KEPT } from '../../../adapters/shared/kept'

/**
 * Temporary project of the current test.
 */
let root = ''

/**
 * Words of a command, one of them with a glob in quotes.
 */
const WORDS = [
  '--file',
  '*.js',
  '**/*.js',
  '**.js',
  `${KEPT}*.js`,
  'missing/*.js',
]

describe('expandWords', () => {
  beforeEach(async () => {
    root = await mkdtemp(path.join(tmpdir(), 'mootant-words-'))
    await mkdir(path.join(root, 'sub'))
    await writeFile(path.join(root, 'sub/c.js'), '')
    await writeFile(path.join(root, 'b.js'), '')
    await writeFile(path.join(root, 'a.js'), '')
  })

  afterEach(async () => {
    await rm(root, { recursive: true, force: true })
  })

  it.each(['sh', '/bin/bash', 'pwsh', '/opt/bunny', 'cmd.sh'])(
    'expands each glob that no quotes keep as the shell %s does',
    async shell => {
      await expect(expandWords(WORDS, root, shell)).resolves.toStrictEqual([
        '--file',
        'a.js',
        'b.js',
        'sub/c.js',
        'a.js',
        'b.js',
        `${KEPT}*.js`,
        'missing/*.js',
      ])
    },
  )

  it.each(['yarn', 'bun'])(
    'leaves a glob with ** to the runner under the shell %s, which goes deeper than sh, and expands the others',
    async shell => {
      let quoted = `${KEPT}*${KEPT}*/*.js`

      await expect(
        expandWords([...WORDS, quoted], root, shell),
      ).resolves.toStrictEqual([
        '--file',
        'a.js',
        'b.js',
        '**/*.js',
        'a.js',
        'b.js',
        `${KEPT}*.js`,
        'missing/*.js',
        quoted,
      ])
    },
  )

  it.each(['cmd', 'cmd.exe', String.raw`C:\Windows\System32\CMD.EXE`])(
    'leaves the globs to the runner as the shell %s does',
    async shell => {
      await expect(expandWords(WORDS, root, shell)).resolves.toStrictEqual(
        WORDS,
      )
    },
  )
})
