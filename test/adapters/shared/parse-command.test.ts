import { describe, expect, it } from 'vitest'

import { parseCommand } from '../../../adapters/shared/parse-command'

describe('parseCommand', () => {
  it('splits commands at shell operators and words at whitespace', () => {
    expect(parseCommand('a b  c && d || e; f | g & h\ni\t j')).toStrictEqual([
      ['a', 'b', 'c'],
      ['d'],
      ['e'],
      ['f'],
      ['g'],
      ['h'],
      ['i', 'j'],
    ])
  })

  it('removes quotes and honours escapes', () => {
    expect(
      parseCommand(String.raw`node --test 'a b/**/*.js' "c \"d\" \$e \x" f\ g h\
i "" \$HOME`),
    ).toStrictEqual([
      [
        'node',
        '--test',
        'a b/**/*.js',
        String.raw`c "d" $e \x`,
        'f g',
        'hi',
        '',
        '$HOME',
      ],
    ])
  })

  it('marks a $ and a backtick the shell keeps as written, for a caller that expands them', () => {
    expect(
      parseCommand(
        'a \'$b\' \\$c "\\$d" "$e" $f \'`g\' "\\`h" "i$"j $\'k\' $"l"',
        '+',
      ),
    ).toStrictEqual([
      [
        'a',
        '+$b',
        '+$c',
        '+$d',
        '$e',
        '$f',
        '+`g',
        '+`h',
        'i+$j',
        '+$k',
        '+$l',
      ],
    ])
  })

  it('marks a *, ? and [ that quotes or a backslash keep, for a caller that expands globs', () => {
    expect(
      parseCommand(
        String.raw`a* 'b*?[' "c*?[d]" \*e f'*' *'g' "$*" "h$" i?`,
        '+',
      ),
    ).toStrictEqual([
      ['a*', 'b+*+?+[', 'c+*+?+[d]', '+*e', 'f+*', '*g', '$+*', 'h+$', 'i?'],
    ])
    expect(parseCommand(String.raw`'b*?[' "c*?[d]" \*e`)).toStrictEqual([
      ['b*?[', 'c*?[d]', '*e'],
    ])
  })

  it('marks a ~ that quotes or a backslash keep, for a caller that looks for the home directory', () => {
    expect(parseCommand(String.raw`~/a "~/b" '~/c' \~/d`, '+')).toStrictEqual([
      ['~/a', '+~/b', '+~/c', '+~/d'],
    ])
  })

  it('marks a { that quotes or a backslash keep, for a caller that expands lists in braces', () => {
    expect(
      parseCommand(String.raw`{a,b} '{a,b}' "x{a,b}" \{a,b}`, '+'),
    ).toStrictEqual([['{a,b}', '+{a,b}', 'x+{a,b}', '+{a,b}']])
  })

  it('marks no { of a variable in double quotes, which the shell expands there', () => {
    expect(
      parseCommand(`"\${A}{b,c}/\${D}" "\\\${A}" '\${A}'`, '+'),
    ).toStrictEqual([[`\${A}+{b,c}/\${D}`, '+$+{A}', '+$+{A}']])
  })

  it('marks a < and > that quotes or a backslash keep, for a caller that takes redirects out', () => {
    expect(
      parseCommand(String.raw`a '<App/>' "2>&1" \>b >c <"d" 2>&1`, '+'),
    ).toStrictEqual([['a', '+<App/+>', '2+>&1', '+>b', '>c', '<d', '2>&1']])
  })

  it('keeps an & right after an unquoted > or < in its word, as part of a redirect', () => {
    expect(
      parseCommand(String.raw`a 2>&1 >&2 <&3 b& c '>'& d \>&e 2>& 1 f >"&" g`),
    ).toStrictEqual([
      ['a', '2>&1', '>&2', '<&3', 'b'],
      ['c', '>'],
      ['d', '>'],
      ['e', '2>&', '1', 'f', '>&', 'g'],
    ])
  })

  it('ends a word before a redirect, but for the number of its file descriptor', () => {
    expect(
      parseCommand(`a.js>b c2>>d 2>e f<g "h">i 3<&4>j k'>'l>&2 >m`),
    ).toStrictEqual([
      [
        'a.js',
        '>b',
        'c2',
        '>>d',
        '2>e',
        'f',
        '<g',
        'h',
        '>i',
        '3<&4',
        '>j',
        'k>l',
        '>&2',
        '>m',
      ],
    ])
  })

  it('keeps operators inside quotes and ignores empty commands', () => {
    expect(parseCommand(`;; echo 'a && b' "c;d"`)).toStrictEqual([
      ['echo', 'a && b', 'c;d'],
    ])
    expect(parseCommand('&& a & b')).toStrictEqual([['a'], ['b']])
    expect(parseCommand('trailing\\')).toStrictEqual([['trailing\\']])
    expect(parseCommand('')).toStrictEqual([])
  })
})
