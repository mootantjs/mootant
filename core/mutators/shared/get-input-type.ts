/**
 * Keywords of the `type` attribute of an input element in HTML.
 */
let inputTypes = new Set([
  'datetime-local',
  'checkbox',
  'password',
  'hidden',
  'search',
  'number',
  'submit',
  'button',
  'month',
  'email',
  'range',
  'color',
  'radio',
  'image',
  'reset',
  'text',
  'date',
  'week',
  'time',
  'file',
  'tel',
  'url',
])

/**
 * Reads the state that a value of the `type` attribute gives an input element.
 * HTML compares the keyword without regard to letter case, and an empty or
 * unknown value gives the Text state, as a missing attribute does.
 *
 * @param value - Value of the attribute.
 * @returns Keyword of the state in lowercase, such as `checkbox` or `text`.
 */
export function getInputType(value: string): string {
  let keyword = value.toLowerCase()
  return inputTypes.has(keyword) ? keyword : 'text'
}
