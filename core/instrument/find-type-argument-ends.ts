import type { Node } from 'oxc-parser'

import type { ParsedSource } from '../../types/source/parsed-source'

import { isExpressionWrapper } from '../tree/is-expression-wrapper'
import { walkTree } from '../tree/walk-tree'

/**
 * Operators whose last `>` may end type arguments.
 */
const CLOSING_OPERATORS = new Set(['>>>', '>>', '>'])

/**
 * Finds where the right operand of a lone `>`, `>>` or `>>>` starts in the
 * TypeScript of a file, with the nodes there that are called. TypeScript reads
 * a `>` right before a `(` or a template as the end of type arguments when a
 * `<` before it opens them: `f(a < b, c > (d))` is a call with the one argument
 * `a<b, c>(d)`, while `f(a < b, c > d)` has two. A shift ends one list with
 * each `>`, so `f(a < b, c < d >> (e))` reads `a<b, c<d>>(e)`. A host that the
 * mutant switch writes there in parentheses must keep the elements apart, and
 * one that is called or tags a template must keep its `this` as well. A `>=`,
 * an arrow and the end of a type assertion end no type arguments, and
 * JavaScript reads none.
 *
 * Some hosts still let the elements read as type arguments. One is a host on a
 * line after the `>` whose original text starts with `+`, `-` or `<`:
 * TypeScript reads no type arguments before those tokens, but after a line
 * break it does before any other that may start an expression, such as the `[`
 * of the host. Another is a host before a `<` whose original text, such as
 * `i++` or `x as number`, takes no type arguments after it: TypeScript tries
 * them after the parentheses of the host, so with `i++` hosted, `f(i++ < n, j >
 * (k))` passes one argument.
 *
 * @param parsed - Parsed file, whose every script and template in TypeScript is
 *   searched.
 * @returns Offsets in the file where such operands start, each with the end
 *   offsets of the nodes that start there and are called: the callee of a call,
 *   the tag of a tagged template and the expression of a called wrapper, such
 *   as `f` of `f<T>` or of `f!`, which passes the `this` of the call on.
 */
export function findTypeArgumentEnds(
  parsed: ParsedSource,
): Map<number, Set<number>> {
  let { template, scripts } = parsed
  let programs = template ? [...scripts, template.parsed] : scripts
  let operands: number[] = []
  let called = new Map<number, Set<number>>()
  for (let { language, program } of programs) {
    if (language !== 'typescript') {
      continue
    }
    walkTree(program, node => {
      if (
        node.type === 'BinaryExpression' &&
        CLOSING_OPERATORS.has(node.operator)
      ) {
        operands.push(node.right.start)
      }
      let callee = readCallee(node, called)
      if (callee) {
        let ends = called.get(callee.start) ?? new Set<number>()
        called.set(callee.start, ends.add(callee.end))
      }
      return true
    })
  }
  return new Map(
    operands.map(start => [start, called.get(start) ?? new Set<number>()]),
  )
}

/**
 * Reads the node that a node calls or tags a template with. A wrapper that is
 * called, such as `f<T>` or `f!`, calls with its expression, which then gets
 * the `this` of the call, so it is read after the node around it.
 *
 * @param node - Node of a program, read after the nodes around it.
 * @param called - End offsets of the called nodes read so far, by their start
 *   offsets.
 * @returns The callee of a call, the tag of a tagged template, the expression
 *   of a called wrapper, or null.
 */
function readCallee(
  node: Node,
  called: ReadonlyMap<number, ReadonlySet<number>>,
): Node | null {
  if (isExpressionWrapper(node)) {
    return called.get(node.start)?.has(node.end) === true ?
        node.expression
      : null
  }
  switch (node.type) {
    case 'TaggedTemplateExpression':
      return node.tag
    case 'CallExpression':
      return node.callee
    default:
      return null
  }
}
