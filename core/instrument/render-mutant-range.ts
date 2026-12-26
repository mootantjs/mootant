import type { MutantRange } from '../../types/mutant/mutant-range'
import type { SiteSyntax } from '../../types/mutant/site-syntax'
import type { TextEdit } from '../../types/source/text-edit'
import type { Mutant } from '../../types/mutant/mutant'

import { getSiteSyntax } from './get-site-syntax'
import { renderBranch } from './render-branch'

/**
 * Where a group sits in the switched text.
 */
interface Placement {
  /**
   * Offsets where the right operands of a lone `>`, `>>` or `>>>` of TypeScript
   * start, whose hosts need an array around them, each with the ends of the
   * nodes that start there and are called.
   */
  typeArgumentEnds: ReadonlyMap<number, ReadonlySet<number>>

  /**
   * Guards by the offsets where the expression statements of statement lists
   * start.
   */
  statementStarts: ReadonlyMap<number, string>

  /**
   * Offsets in JSX where expression hosts need braces.
   */
  jsxBraceStarts: ReadonlySet<number>

  /**
   * How the code of the group reaches the mutant runtime.
   */
  syntax: SiteSyntax

  /**
   * Whether a guard may precede the host; false right after the `(` or the `:`
   * of a parent expression host, where it would be a syntax error and where no
   * `>` comes before the host.
   */
  guarded: boolean
}

/**
 * Mutant that removes an array element or an object member.
 */
type RemovalMutant = Extract<Mutant, { kind: 'property' | 'element' }>

/**
 * Renders the host of one group of mutants, the hosts of its nested groups
 * first. An expression group becomes a chain of conditional expressions, a
 * block group a chain of `if` statements; the last branch holds the original
 * text with the nested hosts in it, and replacement texts are used verbatim.
 * The branches of an expression group are in parentheses (see `renderBranch`);
 * the branch of a mutant hosted around more than it replaces, such as a call
 * whose callee it changes, holds all of that code (see `getBranchText`). A
 * group of removals of array elements or object members becomes one conditional
 * expression around their literal: while none of them is active it runs the
 * literal as written, with the nested hosts in it, and otherwise a copy of the
 * literal that leaves the active element out (see `renderCopy`). An expression
 * group or a group of removals that starts a statement of a statement list gets
 * the guard of that statement in front. An expression group at a quoted JSX
 * attribute value or element child is hosted in braces, where a conditional
 * expression may stand for the value. A group that follows a lone `>`, `>>` or
 * `>>>` of TypeScript is hosted in an array that it is read from, as
 * `[(host)][0]`, since TypeScript would read its parentheses as the arguments
 * of type arguments that the `>` ends; reading an element calls nothing that
 * tests may replace. A group there that is called or tags a template is popped
 * from the array instead, as `[(host)].pop()`, since the element read would get
 * the array as its `this`, while the popped value, like the parenthesized one,
 * carries none.
 *
 * @param range - Group to render.
 * @param source - Text of the file the mutants belong to.
 * @param context - Where the group sits.
 * @param context.statementStarts - Guards by the offsets where the expression
 *   statements of statement lists start (see `findStatementStarts`).
 * @param context.jsxBraceStarts - Offsets where JSX hosts need braces (see
 *   `findJsxBraceStarts`), none when omitted.
 * @param context.typeArgumentEnds - Offsets where the right operands of a lone
 *   `>`, `>>` or `>>>` of TypeScript start, each with the ends of the nodes
 *   that start there and are called (see `findTypeArgumentEnds`); none when
 *   omitted.
 * @param context.syntax - How the code reaches the mutant runtime; the syntax
 *   of script code when omitted.
 * @returns Text that replaces the range in the switched file.
 */
export function renderMutantRange(
  range: MutantRange,
  source: string,
  context: {
    typeArgumentEnds?: ReadonlyMap<number, ReadonlySet<number>>
    statementStarts: ReadonlyMap<number, string>
    jsxBraceStarts?: ReadonlySet<number>
    syntax?: SiteSyntax
  },
): string {
  return renderRange(range, source, {
    typeArgumentEnds: context.typeArgumentEnds ?? new Map(),
    jsxBraceStarts: context.jsxBraceStarts ?? new Set(),
    syntax: context.syntax ?? getSiteSyntax(false),
    statementStarts: context.statementStarts,
    guarded: true,
  })
}

/**
 * Renders one group with its nested groups.
 *
 * @param range - Group to render.
 * @param source - Text of the file the mutants belong to.
 * @param placement - Statement starts, ends of type arguments, JSX brace
 *   positions, runtime syntax and whether the host may need a guard.
 * @returns Text that replaces the range.
 */
function renderRange(
  range: MutantRange,
  source: string,
  placement: Placement,
): string {
  let { typeArgumentEnds, statementStarts, jsxBraceStarts, guarded, syntax } =
    placement
  let { runtime, quote } = syntax
  let original = ''
  let cursor = range.start
  for (let child of range.children) {
    original += source.slice(cursor, child.start)
    original += renderRange(child, source, {
      ...placement,
      guarded: range.kind === 'block' || child.start !== range.start,
    })
    cursor = child.end
  }
  original += source.slice(cursor, range.end)
  if (range.kind === 'block') {
    let branches = range.mutants.map(
      mutant =>
        `if (${runtime}?.hit(${quote(mutant.id)})) {${mutant.replacement}}`,
    )
    return `{ ${branches.join(' else ')} else {${original}} }`
  }
  let guard = guarded ? (statementStarts.get(range.start) ?? '') : ''
  let host: string
  if (range.kind === 'expression') {
    let branches = range.mutants.map(
      mutant =>
        `${runtime}?.hit(${quote(mutant.id)}) ? ${renderBranch(getBranchText(mutant, range, source))} : `,
    )
    host = `${guard}(${branches.join('')}${renderBranch(original)})`
  } else {
    let ids = range.mutants.map(mutant => quote(mutant.id)).join(', ')
    let copy = renderCopy(range, source, syntax)
    host = `${guard}(${runtime}?.hitAny([${ids}]) ? ${copy} : ${original})`
  }
  let called = guarded ? typeArgumentEnds.get(range.start) : undefined
  if (called) {
    return called.has(range.end) ? `[${host}].pop()` : `[${host}][0]`
  }
  return jsxBraceStarts.has(range.start) ? `{${host}}` : host
}

/**
 * Renders the copy of a literal that the switched file runs while one of the
 * removals of its elements or members is active, from the original text, with
 * no nested host, since no other mutant is active then. A removed element of an
 * array becomes the gap of the runtime while its removal is active, which the
 * runtime then cuts out of the built array, and a removed spread spreads an
 * empty iterable of the runtime instead, so neither runs an iterator or a
 * method of the array prototype. A removed member of an object is spread from
 * an object of its own, `...(active ? {} : { b })`, with spaced braces, so a
 * member that ends with `}` does not write `}}`, which would end an
 * interpolation of a Vue template. The copy grows with the literal, not with
 * the number of its removals, but a literal inside it is copied once more, so
 * nested literals with removals grow with the depth of the nesting, as any
 * replacement that keeps the code inside it does.
 *
 * @param range - Group of removals of one literal.
 * @param source - Text of the file the mutants belong to.
 * @param syntax - How the code reaches the mutant runtime.
 * @returns Text of the copy.
 */
function renderCopy(
  range: MutantRange,
  source: string,
  syntax: SiteSyntax,
): string {
  let { runtime, quote } = syntax
  let mutants = range.mutants.filter(isRemoval)
  let removals = new Map<number, { focus: TextEdit; ids: string[] }>()
  for (let { focus, id } of mutants) {
    let removal = removals.get(focus.start)
    if (removal === undefined) {
      removals.set(focus.start, { ids: [id], focus })
    } else {
      removal.ids.push(id)
    }
  }
  let sorted = [...removals.values()].toSorted(
    (left, right) => left.focus.start - right.focus.start,
  )
  let copy = ''
  let cursor = range.start
  for (let { focus, ids } of sorted) {
    let active = ids
      .map(id => `${runtime}.active === ${quote(id)}`)
      .join(' || ')
    let text = source.slice(focus.start, focus.end)
    copy += source.slice(cursor, focus.start)
    if (range.kind === 'property') {
      copy += `...(${active} ? {} : { ${text} })`
    } else if (text.startsWith('...')) {
      copy += `...(${active} ? ${runtime}.none : ${text.slice(3)})`
    } else {
      copy += `(${active} ? ${runtime}.gap : ${text})`
    }
    cursor = focus.end
  }
  copy += source.slice(cursor, range.end)
  return range.kind === 'property' ? copy : `${runtime}.cut(${copy})`
}

/**
 * Reads what a mutant of an expression group runs in place of the range of the
 * group: its replacement, or, when the group is wider than the code it
 * replaces, the original text of the group with the replacement in it, in
 * parentheses, which keep the `this` of a method called through them. No other
 * mutant is active then, so that text has no nested host.
 *
 * @param mutant - Mutant of the group.
 * @param range - Group the mutant is hosted in.
 * @param source - Text of the file the mutants belong to.
 * @returns Text of the branch, without parentheses.
 */
function getBranchText(
  mutant: Mutant,
  range: MutantRange,
  source: string,
): string {
  let { replacement, start, end } = mutant
  if (start === range.start && end === range.end) {
    return replacement
  }
  let before = source.slice(range.start, start)
  let after = source.slice(end, range.end)
  return `${before}(${replacement})${after}`
}

/**
 * Tells whether a mutant removes an array element or an object member, as every
 * mutant of a group of removals does.
 *
 * @param mutant - Mutant of the group.
 * @returns Whether it is a removal, with its focus and literal.
 */
function isRemoval(mutant: Mutant): mutant is RemovalMutant {
  return mutant.kind === 'element' || mutant.kind === 'property'
}
