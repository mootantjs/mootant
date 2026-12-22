import { getSourceBlocks } from '../parser/get-source-blocks'
import { parseFile } from '../parser/parse-file'
import { walkTree } from '../tree/walk-tree'

/**
 * Finds quoted JSX attribute values and direct element or fragment children. A
 * conditional expression may stand in their place only inside braces.
 *
 * @param file - Name of the file, whose extension selects the language; every
 *   script block of a component file is parsed.
 * @param source - Text of the file as read.
 * @returns Offsets in `source` where expression hosts need JSX braces.
 * @throws Error - When the text does not parse.
 */
export function findJsxBraceStarts(file: string, source: string): Set<number> {
  let starts = new Set<number>()
  for (let block of getSourceBlocks(file, source)) {
    let outcome = parseFile(file, block.text, block)
    if (outcome.kind === 'failed') {
      throw new Error(`The original text of ${file} does not parse.`)
    }
    walkTree(outcome.parsed.program, (node, slot) => {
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
