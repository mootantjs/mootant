import { beforeEach, afterEach, describe, expect, it } from 'vitest'
import { writeFile, mkdtemp, mkdir, rm } from 'node:fs/promises'
import { realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import type { ShellRules } from '../../../adapters/node-test/types/shell-rules'

import { expandCommandWords } from '../../../adapters/node-test/expand-command-words'
import { parseCommand } from '../../../adapters/shared/parse-command'
import { KEPT } from '../../../adapters/shared/kept'

/**
 * Temporary project of the current test.
 */
let root = ''

describe('expandCommandWords', () => {
  beforeEach(async () => {
    root = realpathSync(await mkdtemp(path.join(tmpdir(), 'mootant-words-')))
    await mkdir(path.join(root, 'test/sub'), { recursive: true })
    await Promise.all(
      ['test/b.js', 'test/a.js', 'test/sub/c.js', 'test/$d.js'].map(name =>
        writeFile(path.join(root, name), ''),
      ),
    )
  })

  afterEach(async () => {
    await rm(root, { recursive: true, force: true })
  })

  it.each<[string, ShellRules, string]>([
    [
      `x test/[ab].js "test/*.js" {a,b}.js`,
      { globs: 'posix', braces: false },
      'x test/a.js test/b.js test/*.js {a,b}.js',
    ],
    [
      `x test/{sub/*,b}.js A={1,2} "{a,b}.js" none/*.js`,
      { globs: 'posix', braces: true },
      'x test/sub/c.js test/b.js A={1,2} {a,b}.js none/*.js',
    ],
    [`x ./test/**/*.js`, { globs: 'posix', braces: true }, 'x ./test/sub/c.js'],
    [
      `x test/**/*.js "test/*.js" test/{a,b}.js none/*.js`,
      { globs: 'deep', braces: false },
      'x test/$d.js test/a.js test/b.js test/sub/c.js test/*.js test/a.js test/b.js none/*.js',
    ],
    [
      `x ./test/[ab].js ./none/*.js`,
      { globs: 'deep', braces: false },
      'x ./test/a.js ./test/b.js ./none/*.js',
    ],
    [`x test/*.js {a,b}.js`, { globs: 'none', braces: false }, ''],
    [`x test/*.js {a,b}.js`, { braces: null, globs: null }, ''],
  ])('reads the words of %s with the rules %j', async (line, rules, words) => {
    let given = parseCommand(line, KEPT)[0]!
    let expanded = await expandCommandWords(given, rules, root)

    expect(expanded.map(word => word.replaceAll(KEPT, ''))).toStrictEqual(
      (words === '' ? line : words).split(' '),
    )
  })

  it('marks each $ of a path that a glob matched', async () => {
    let rules = { braces: false, globs: 'deep' } as const

    await expect(
      expandCommandWords(['test/$*.js'], rules, root),
    ).resolves.toStrictEqual([`test/${KEPT}$d.js`])
  })
})
