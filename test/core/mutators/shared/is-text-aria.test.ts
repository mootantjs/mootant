// cspell:ignore braillelabel brailleroledescription colindextext rowindextext

import { describe, expect, it } from 'vitest'

import { isTextAria } from '../../../../core/mutators/shared/is-text-aria'

describe('isTextAria', () => {
  it.each([
    'aria-brailleroledescription',
    'aria-activedescendant',
    'aria-roledescription',
    'aria-braillelabel',
    'aria-colindextext',
    'aria-errormessage',
    'aria-keyshortcuts',
    'aria-rowindextext',
    'aria-describedby',
    'aria-description',
    'aria-placeholder',
    'aria-labelledby',
    'aria-valuetext',
    'aria-controls',
    'aria-details',
    'aria-flowto',
    'aria-label',
    'aria-owns',
  ])('reads %s as a text or ids', name => {
    expect(isTextAria(name)).toBe(true)
  })

  it.each([
    'aria-multiselectable',
    'aria-autocomplete',
    'aria-orientation',
    'aria-dropeffect',
    'aria-haspopup',
    'aria-valuenow',
    'aria-current',
    'aria-hidden',
    'aria-atomic',
    'aria-level',
    'aria-modal',
    'aria-live',
    'aria-sort',
    'aria-Label',
    'aria-',
    'label',
    'title',
    'id',
  ])('reads %s as no text or ids', name => {
    expect(isTextAria(name)).toBe(false)
  })
})
