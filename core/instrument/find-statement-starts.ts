import type { Program } from 'oxc-parser'

import type { ParsedSource } from '../../types/source/parsed-source'

import { getComponentFramework } from '../parser/get-component-framework'
import { getStatementList } from '../syntax/get-statement-list'
import { indexTree } from '../tree/index-tree'

/**
 * Program of a file and how the statements of its lists are guarded.
 */
interface GuardedProgram {
  /**
   * Nodes only the synthetic module of a template has.
   */
  hosts: ReadonlySet<unknown>

  /**
   * Whether the first statement of a list goes without a guard.
   */
  skipFirst: boolean

  /**
   * Program of a script block or of the template.
   */
  program: Program

  /**
   * Text that precedes a parenthesized host at a statement start.
   */
  guard: string
}

/**
 * Finds where the expression statements that sit in a statement list, such as
 * the body of a block, start, with the guard an expression hosted in
 * parentheses there needs in front, so a previous line without a semicolon does
 * not take the parentheses as call arguments. The guard is `;`. The statements
 * of the parsed template of a Svelte or Vue component count too, such as those
 * in the body of an event handler; the statements of the synthetic module that
 * holds the template code do not. Vue compiles an event handler by whether its
 * text has a `;`: a function handler that gains one no longer compiles, and an
 * inline one becomes a block body whose result, such as a promise Vue sends
 * rejections of to its error handler, is lost. So a statement of a Vue template
 * is guarded with an empty block, which no expression continues with and which
 * ends before the host, unlike an operator such as `void`; the first statement
 * of a list, which nothing precedes, is not guarded.
 *
 * @param parsed - Parsed file, whose every script and template is searched.
 * @returns Guards by the offsets in the file where such statements start.
 */
export function findStatementStarts(parsed: ParsedSource): Map<number, string> {
  let { template, scripts, file } = parsed
  let starts = new Map<number, string>()
  let programs: GuardedProgram[] = scripts.map(({ program }) => ({
    skipFirst: false,
    hosts: new Set(),
    guard: ';',
    program,
  }))
  if (template) {
    let vue = getComponentFramework(file) === 'vue'
    programs.push({
      program: template.parsed.program,
      guard: vue ? '{}' : ';',
      hosts: template.hosts,
      skipFirst: vue,
    })
  }
  for (let { skipFirst, program, hosts, guard } of programs) {
    let tree = indexTree(program)
    for (let node of tree.slots.keys()) {
      if (node.type !== 'ExpressionStatement' || hosts.has(node)) {
        continue
      }
      let list = getStatementList(tree, node)
      if (list && (!skipFirst || list[0] !== node)) {
        starts.set(node.start, guard)
      }
    }
  }
  return starts
}
