// cspell:ignore braillelabel brailleroledescription colindextext rowindextext

/**
 * ARIA attributes that hold a text or the ids of other elements.
 */
let textAria = new Set([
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
])

/**
 * Tells whether an ARIA attribute holds a text or the ids of other elements,
 * such as `aria-label` or `aria-describedby`. Every other ARIA attribute takes
 * a token, such as `polite` or `page`, `true` or `false`, or a number.
 *
 * @param name - Name of the attribute.
 * @returns Whether the attribute holds a text or ids.
 */
export function isTextAria(name: string): boolean {
  return textAria.has(name)
}
