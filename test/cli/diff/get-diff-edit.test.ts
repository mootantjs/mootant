import { describe, expect, it } from 'vitest'

import { getDiffEdit } from '../../../cli/diff/get-diff-edit'

describe('getDiffEdit', () => {
  it('picks the focus that the replacement amounts to, with the mutant as its change', () => {
    let focus = { replacement: '', start: 6, end: 19 }
    let mutant = {
      original: '<form role="search">\n  <p>One</p>\n</form>',
      replacement: '<form >\n  <p>One</p>\n</form>',
      start: 0,
      end: 41,
      focus,
    }

    expect(getDiffEdit(mutant)).toStrictEqual({ ...focus, change: mutant })
  })

  it('picks the mutant whose replacement changes more than its focus', () => {
    let mutant = {
      focus: { replacement: '', start: 5, end: 6 },
      replacement: '',
      original: 'a, ',
      start: 5,
      end: 8,
    }

    expect(getDiffEdit(mutant)).toBe(mutant)
  })

  it('picks a mutant without a focus', () => {
    let mutant = { replacement: 'a - b', original: 'a + b', start: 4, end: 9 }

    expect(getDiffEdit(mutant)).toBe(mutant)
  })
})
