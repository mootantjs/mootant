import { describe, expect, it } from 'vitest'

import { parseCommandLine } from '../../../adapters/node-test/parse-command-line'
import { KEPT } from '../../../adapters/shared/kept'

describe('parseCommandLine', () => {
  it('reads quotes and backslashes as a POSIX shell does', () => {
    expect(
      parseCommandLine(String.raw`node --test 'a b/*.js' test\ing.js`, {
        globs: 'posix',
        braces: true,
      }),
    ).toStrictEqual([['node', '--test', `a b/${KEPT}*.js`, 'testing.js']])
  })

  it.each<[string, string[][]]>([
    [
      String.raw`node --test test\weak.js test\strong.js`,
      [
        [
          'node',
          '--test',
          String.raw`test\weak.js`,
          String.raw`test\strong.js`,
        ],
      ],
    ],
    [
      `node --test 'test/*.js' "a b/*.js"`,
      [['node', '--test', `'test/*.js'`, `a b/${KEPT}*.js`]],
    ],
    [
      String.raw`node --test "test\a b\c.js" "say \"hi\""`,
      [['node', '--test', String.raw`test\a b\c.js`, 'say "hi"']],
    ],
    [
      'node --test $A `b` ~/c.js d;e && lint',
      [
        [
          'node',
          '--test',
          `${KEPT}$A`,
          `${KEPT}\`b${KEPT}\``,
          `${KEPT}~/c.js`,
          'd;e',
        ],
        ['lint'],
      ],
    ],
    [
      'node --test "$A `b`" "open',
      [['node', '--test', `${KEPT}$A ${KEPT}\`b${KEPT}\``, 'open']],
    ],
  ])('reads %s as cmd.exe hands it over', (line, commands) => {
    expect(
      parseCommandLine(line, { globs: 'none', braces: false }),
    ).toStrictEqual(commands)
  })
})
