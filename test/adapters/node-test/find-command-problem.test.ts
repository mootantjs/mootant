import { describe, expect, it } from 'vitest'
import path from 'node:path'

import { findCommandProblem } from '../../../adapters/node-test/find-command-problem'
import { parseCommand } from '../../../adapters/shared/parse-command'
import { KEPT } from '../../../adapters/shared/kept'

/* Cspell:words allexport dotglob errexit noglob nounset pipefail shopt xtrace */

/**
 * Root of the project of the tests.
 */
let root = path.resolve('project')

/**
 * Finds the problem of the last command of a line, whose words after the first
 * name test files.
 *
 * @param line - Command line.
 * @param rules - Rules of its shell, those of bash by default.
 * @returns What `findCommandProblem` gives.
 */
function find(
  line: string,
  rules: Parameters<typeof findCommandProblem>[2]['rules'] = {
    globs: 'posix',
    braces: true,
  },
): string | null {
  let commands = parseCommand(line, KEPT)
  return findCommandProblem(commands.at(-1)!.slice(1), commands.slice(0, -1), {
    shell: 'the-shell',
    rules,
    root,
  })
}

describe('findCommandProblem', () => {
  it.each([
    'lint && test a.js "test/*.js" test/*.js {a,b}.js',
    `test '$A.js' '~/a.js' "\\$(b).js" a~b.js`,
    'cd packages/a && build && cd ../.. && test',
    'set -o errexit -o nounset -o verbose -o xtrace +o allexport; test',
    'rm -rf dist && npm run build -- --force && test a.js',
    'set -e && set -euo pipefail 2>/dev/null; set; test',
    'test case{1..2}/*.js "test/**/case{1..2}.js"',
    'set NODE_OPTIONS=--import tsx && test',
    'test a.js --concurrency=$COUNT',
    'set NODE_ENV=test && test',
    'test test/**/*.js',
    'cd . && test',
  ])('finds none in %s', line => {
    expect(find(line)).toBeNull()
  })

  it.each([
    ['set -f', 'set -f && test test/*.js'],
    ['set -ef', 'set -ef; set +f; test'],
    ['set -o noglob', 'set -o noglob; cd test; test'],
    ['set -- test/*.js', `set -- 'test/*.js' && test`],
    ['set a.js b.js', 'set a.js b.js && test'],
    ['set -- A=1 b.js', 'set -- A=1 b.js && test'],
    ['shopt -s dotglob', 'shopt -s dotglob; test'],
  ])(
    'tells that %s changes what the shell makes of the words: %s',
    (setting, line) => {
      expect(find(line)).toBe(
        `The test command runs after "${setting}", which changes what the shell makes of its words; set nodeTestAdapter({ files }).`,
      )
    },
  )

  it.each(['cd "test/unit" && test a.js', 'cd x; cd test/unit; test'])(
    'tells that the command does not run in the root: %s',
    line => {
      expect(find(line)).toBe(
        'The test command runs after "cd test/unit", so not in the root of the project as far as mootant can tell; run mootant in that folder, with a configuration file of its own there, or set nodeTestAdapter({ files }) to run its test files from the root.',
      )
    },
  )

  it.each(['cd $HOME', 'cd ~', 'cd -', 'cd'])(
    'cannot tell where %s leads',
    move => {
      expect(find(`${move} && test`)).toContain(
        `The test command runs after "${move}", so not in the root`,
      )
    },
  )

  it.each(["test $(find test -name '*.js')", 'test `ls test`'])(
    'tells that the files come from another command: %s',
    line => {
      expect(find(line)).toBe(
        'The test command takes its test files from the output of another command, and mootant runs no command of a project to find them; set nodeTestAdapter({ files }).',
      )
    },
  )

  it.each(['$FILES', `\${FILES:-a.js}`, 'test/$1.js', '~/a.js', '%FILES%'])(
    'cannot tell what %s stands for',
    word => {
      expect(find(`test a.js ${word}`)).toBe(
        `mootant cannot tell what ${word} of the test command stands for; set nodeTestAdapter({ files }).`,
      )
    },
  )

  it('does not know how a shell without rules reads globs and lists that quotes do not keep', () => {
    let unknown = { braces: null, globs: null }

    expect(find('test a.js test/*.js', unknown)).toBe(
      'mootant does not know how the-shell reads test/*.js of the test command; put it in double quotes, so that Node reads it, or set nodeTestAdapter({ files }).',
    )
    expect(find('test {a,b}.js', unknown)).toContain('reads {a,b}.js of')
    expect(find('test {a,b}.js', { globs: 'posix', braces: null })).toContain(
      'reads {a,b}.js of',
    )
    expect(find('test "test/*.js" "{a,b}.js" {a}.js', unknown)).toBeNull()
    expect(find('test test/*.js', { globs: 'posix', braces: null })).toBeNull()
  })

  it('does not read a range in braces beside ** where the shell does so before the glob', () => {
    let line = 'test a.js test/**/{case{1..2},b}.js'

    expect(find(line)).toBe(
      'mootant does not know how the-shell reads test/**/{case{1..2},b}.js of the test command; put it in double quotes, so that Node reads it, or set nodeTestAdapter({ files }).',
    )
    expect(find(line, { globs: 'posix', braces: false })).toBeNull()
  })
})
