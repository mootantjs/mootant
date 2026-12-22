import type { JSXOpeningElement } from 'oxc-parser'

import type { SourceCode } from '../../../types/source/source-code'

import { getImplicitRole } from './get-implicit-role'

/**
 * Tells whether a role, quoted or a string in braces, leaves a built-in element
 * with the role it has without one: the role is empty, or names the implicit
 * role of the element (see `getImplicitRole`), letter case and the white space
 * around it aside, and with `none` standing for `presentation`. Removing such a
 * role, or emptying it, changes nothing.
 *
 * @param role - Value of the `role` attribute.
 * @param element - Opening tag of the element.
 * @param source - Source and parent links.
 * @returns Whether the element has that role anyway.
 */
export function isImplicitRole(
  role: string,
  element: JSXOpeningElement,
  source: SourceCode,
): boolean {
  let name = role.trim().toLowerCase()
  return (
    name === '' ||
    (name === 'none' ? 'presentation' : name) ===
      getImplicitRole(element, source)
  )
}
