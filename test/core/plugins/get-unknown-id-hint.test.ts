import { describe, expect, it } from 'vitest'

import { getUnknownIdHint } from '../../../core/plugins/get-unknown-id-hint'

describe('getUnknownIdHint', () => {
  let namespaces = new Set(['acme', 'r'])

  it('names the namespace of an id when no plugin is registered under it', () => {
    expect(getUnknownIdHint('react/effect-dependencies', namespaces)).toBe(
      ' No plugin is registered as "react".',
    )
  })

  it('tells that only a plugin names its own mutators and presets with ./', () => {
    expect(getUnknownIdHint('./effect-dependencies', namespaces)).toBe(
      ' Only a plugin names its own mutators and presets with "./"; use the full id.',
    )
  })

  it.each([
    'acme/no-await',
    'string-literal',
    '../no-await',
    'a/b/c',
    '/no-await',
    'React/hooks',
  ])('gives no hint for %j', id => {
    expect(getUnknownIdHint(id, namespaces)).toBe('')
  })
})
