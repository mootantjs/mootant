import type { ParsedSource } from '../../types/source/parsed-source'

import { walkTree } from '../tree/walk-tree'

/**
 * Finds quoted JSX attribute values and direct element or fragment children. A
 * conditional expression may stand in their place only inside braces.
 *
 * @param parsed - Parsed file, whose every script is searched, except
 *   TypeScript without JSX.
 * @returns Offsets in the file where expression hosts need JSX braces.
 */
export function findJsxBraceStarts(parsed: ParsedSource): Set<number> {
  let starts = new Set<number>()
  for (let { program, lang } of parsed.scripts) {
    if (lang === 'ts') {
      continue
    }
    walkTree(program, (node, slot) => {
      if (node.type === 'JSXAttribute' && node.value?.type === 'Literal') {
        starts.add(node.value.start)
      } else if (
        slot.key === 'children' &&
        (node.type === 'JSXElement' || node.type === 'JSXFragment')
      ) {
        starts.add(node.start)
      }
      return true
    })
  }
  return starts
}
