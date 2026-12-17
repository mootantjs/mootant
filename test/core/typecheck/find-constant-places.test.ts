import { describe, expect, it } from 'vitest'

import { findConstantPlaces } from '../../../core/typecheck/find-constant-places'

describe('findConstantPlaces', () => {
  it('finds the whole tests of statements and the values no test reads', () => {
    let source = [
      'if (a) b()',
      'while (c) d()',
      'do e()',
      'while (f)',
      'for (; h; ) i()',
      'for (; k; j++) l()',
      'if ((m)) n()',
      'o = p ? q : r',
      's = t && u',
      'v ||= w',
      'let x = y, z = !aa',
      'const ab = ac',
      'call(ad, [ae], { af: ag })',
      'new Ctor(ah)',
      'function ai(aj = ak): boolean { return al }',
      'function am() { return an }',
      'let ao = (): boolean => ap',
      'let aq = () => ar',
      'class As { at = au }',
      'let av = (aw as boolean)',
      'let ax = <Tag ay={az} />',
      'if ((ba = bb)) bc()',
      'bd = be = bf',
    ].join('\n')

    let places = [...findConstantPlaces('example.tsx', source)]
      .toSorted(([left], [right]) => left - right)
      .flatMap(([start, ends]) =>
        [...ends].map(end => source.slice(start, end)),
      )

    expect(places).toStrictEqual([
      'a',
      'c',
      'f',
      'h',
      '(m)',
      'p ? q : r',
      't && u',
      'y',
      '!aa',
      'ad',
      '[ae]',
      'ae',
      '{ af: ag }',
      'ag',
      'ah',
      'ak',
      'al',
      '(): boolean => ap',
      'ap',
      '() => ar',
      'au',
      '(aw as boolean)',
      'aw as boolean',
      'aw',
      '<Tag ay={az} />',
      'az',
      '(ba = bb)',
      'be = bf',
    ])
  })

  it('throws when the text does not parse', () => {
    expect(() => findConstantPlaces('example.ts', 'if (')).toThrow(
      'The original text of example.ts does not parse.',
    )
  })
})
