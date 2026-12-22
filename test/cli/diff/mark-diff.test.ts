import { describe, expect, it } from 'vitest'

import type { MarkedGrapheme } from '../../../cli/diff/mark-diff'

import { markDiff } from '../../../cli/diff/mark-diff'

/**
 * Prints marked lines with the changed characters in brackets.
 *
 * @param lines - Marked lines.
 * @returns Lines as text.
 */
function show(lines: MarkedGrapheme[][]): string[] {
  return lines.map(line =>
    line
      .map(grapheme =>
        grapheme.changed ? `[${grapheme.text}]` : grapheme.text,
      )
      .join('')
      .replaceAll('][', ''),
  )
}

describe('markDiff', () => {
  it('marks the changed words of a mutant', () => {
    let marked = markDiff({
      before: ['  x = a ?? b'],
      after: ['  x = a || b'],
      replacement: 'a || b',
      original: 'a ?? b',
      endColumn: 13,
      cutStart: 0,
      start: 30,
      cutEnd: 0,
      column: 7,
      line: 3,
      end: 36,
    })

    expect(show(marked.before)).toStrictEqual(['  x = a [??] b'])
    expect(show(marked.after)).toStrictEqual(['  x = a [||] b'])
  })

  it('marks across lines', () => {
    let marked = markDiff({
      before: ['if (a) {', '  b()', '}'],
      original: 'if (a) {\n  b()\n}',
      replacement: ';',
      after: [';'],
      endColumn: 2,
      cutStart: 0,
      cutEnd: 0,
      column: 1,
      start: 0,
      line: 1,
      end: 16,
    })

    expect(show(marked.before)).toStrictEqual(['[if (a) {]', '[  b()]', '[}]'])
    expect(show(marked.after)).toStrictEqual(['[;]'])
  })

  it('marks a focus that the replacement applies as it is', () => {
    let marked = markDiff({
      focus: {
        replacement: '[^]',
        original: '[0-9]',
        column: 3,
        start: 20,
        line: 2,
        end: 25,
      },
      replacement: 'f(\n/x[^]/',
      original: 'f(\n/x[0-9]/',
      before: ['/x[0-9]/'],
      after: ['/x[^]/'],
      endColumn: 9,
      cutStart: 0,
      start: 15,
      cutEnd: 0,
      column: 1,
      line: 1,
      end: 26,
    })

    expect(show(marked.before)).toStrictEqual(['/x[[0-9]]/'])
    expect(show(marked.after)).toStrictEqual(['/x[[^]]/'])
  })

  it('marks a focus of several lines whose lines the report shows', () => {
    let marked = markDiff({
      focus: {
        original: '<p>\n  One\n</p>',
        replacement: '',
        column: 3,
        start: 9,
        line: 2,
        end: 23,
      },
      original: '<main>\n  <p>\n  One\n</p>\n</main>',
      replacement: '<main>\n  \n</main>',
      before: ['  <p>', '  One', '</p>'],
      after: ['  '],
      endColumn: 8,
      cutStart: 0,
      cutEnd: 0,
      column: 1,
      start: 0,
      line: 1,
      end: 31,
    })

    expect(show(marked.before)).toStrictEqual(['  [<p>]', '[  One]', '[</p>]'])
    expect(show(marked.after)).toStrictEqual(['  '])
  })

  it('marks a focus by its own position when the report shows its lines', () => {
    let marked = markDiff({
      focus: {
        replacement: '',
        original: 'One',
        column: 6,
        start: 23,
        line: 2,
        end: 26,
      },
      replacement: '<main>\n  <p></p>\n</main>',
      original: '<main>\n  <p>One</p>\n</main>',
      before: ['  <p>One</p>'],
      after: ['  <p></p>'],
      endColumn: 8,
      cutStart: 0,
      column: 12,
      cutEnd: 0,
      start: 11,
      line: 1,
      end: 38,
    })

    expect(show(marked.before)).toStrictEqual(['  <p>[One]</p>'])
    expect(show(marked.after)).toStrictEqual(['  <p></p>'])
  })

  it('marks the range of a removal whose focus leaves out its comma', () => {
    let marked = markDiff({
      focus: {
        replacement: '',
        original: 'a',
        column: 3,
        start: 5,
        line: 2,
        end: 6,
      },
      before: ['f(', '  a,', '  b,', ')'],
      original: 'f(\n  a,\n  b,\n)',
      after: ['f(', '  b,', ')'],
      replacement: 'f(\n  b,\n)',
      endColumn: 2,
      cutStart: 0,
      cutEnd: 0,
      column: 1,
      start: 0,
      line: 1,
      end: 14,
    })

    expect(show(marked.before)).toStrictEqual(['f(', '  [a,]', '[  ]b,', ')'])
    expect(show(marked.after)).toStrictEqual(['f(', '  b,', ')'])
  })

  it('shifts columns of lines the report cut', () => {
    let marked = markDiff({
      focus: {
        replacement: '[^]',
        original: '[0-9]',
        column: 16,
        start: 15,
        line: 1,
        end: 20,
      },
      before: ['= /x[0-9]/.test(a)'],
      after: ['= /x[^]/.test(a)'],
      replacement: '/x[^]/',
      original: '/x[0-9]/',
      endColumn: 21,
      cutStart: 10,
      cutEnd: 30,
      column: 13,
      start: 12,
      line: 1,
      end: 20,
    })

    expect(show(marked.before)).toStrictEqual(['= /x[[0-9]]/.test(a)'])
    expect(show(marked.after)).toStrictEqual(['= /x[[^]]/.test(a)'])
    expect(marked).toMatchObject({ cutStart: true, cutEnd: true })
  })

  it('shifts only the first line of a multi-line mutant the report cut', () => {
    let marked = markDiff({
      before: ['x = f(', '  a,', ') ?? b'],
      after: ['x = f(', '  a,', ') || b'],
      replacement: 'f(\n  a,\n) || b',
      original: 'f(\n  a,\n) ?? b',
      endColumn: 7,
      cutStart: 4,
      cutEnd: 0,
      column: 9,
      start: 8,
      line: 1,
      end: 22,
    })

    expect(show(marked.before)).toStrictEqual(['x = f(', '  a,', ') [??] b'])
    expect(marked).toMatchObject({ cutStart: true, cutEnd: false })
  })
})
