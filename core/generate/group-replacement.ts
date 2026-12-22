import type { Node } from 'oxc-parser'

import type { Replacement } from '../../types/mutator/replacement'
import type { ParsedFile } from '../../types/source/parsed-file'
import type { TreeIndex } from '../../types/syntax/tree-index'
import type { NodeSlot } from '../../types/syntax/node-slot'

import { countListElements } from '../text/count-list-elements'
import { readReplacementText } from './read-replacement-text'
import { getReplacementKind } from './get-replacement-kind'
import { needsGrouping } from '../text/needs-grouping'
import { readsAsList } from '../text/reads-as-list'

/**
 * Start where the first tokens of a text change what the code around it reads:
 * of a statement, of the body of an arrow function or after `export default`,
 * where an object literal, `function` or `class` would read as a block or a
 * declaration, and of the argument of `return`, `throw` or `yield`, which a
 * line break before the text would cut off.
 */
type Lead = 'statement' | 'keyword' | 'export' | 'body'

/**
 * Level of a sequence, which only a slot that takes any expression accepts.
 */
const SEQUENCE_LEVEL = 0

/**
 * Level of an assignment, an arrow function and `yield`, which an argument, an
 * element, a property value or an initializer accepts.
 */
const ASSIGNMENT_LEVEL = 1

/**
 * Level of a conditional expression, which the branches of a conditional
 * accept.
 */
const CONDITIONAL_LEVEL = 2

/**
 * Level of a binary or logical expression, which the test of a conditional
 * accepts; `needsGrouping` splits it by operator.
 */
const BINARY_LEVEL = 3

/**
 * Level of a unary expression, such as `-a` or `await a`, which the operand of
 * a unary operator accepts.
 */
const UNARY_LEVEL = 4

/**
 * Level of a call, a member and every other expression that binds as tightly,
 * which the object of a member and a callee accept.
 */
const CALL_LEVEL = 5

/**
 * How tightly each type of expression binds; a type left out binds as tightly
 * as a call. A JSX element binds as a unary expression, since TypeScript reads
 * no member, call, tag or `!` after it.
 */
let levels = new Map<string, number>([
  ['ArrowFunctionExpression', ASSIGNMENT_LEVEL],
  ['ConditionalExpression', CONDITIONAL_LEVEL],
  ['AssignmentExpression', ASSIGNMENT_LEVEL],
  ['TSSatisfiesExpression', BINARY_LEVEL],
  ['SequenceExpression', SEQUENCE_LEVEL],
  ['YieldExpression', ASSIGNMENT_LEVEL],
  ['LogicalExpression', BINARY_LEVEL],
  ['BinaryExpression', BINARY_LEVEL],
  ['UpdateExpression', UNARY_LEVEL],
  ['TSTypeAssertion', UNARY_LEVEL],
  ['AwaitExpression', UNARY_LEVEL],
  ['UnaryExpression', UNARY_LEVEL],
  ['TSAsExpression', BINARY_LEVEL],
  ['JSXFragment', UNARY_LEVEL],
  ['JSXElement', UNARY_LEVEL],
])

/**
 * Parents whose expression slots take any expression, a sequence included.
 */
let expressionParents = new Set([
  'ParenthesizedExpression',
  'ExpressionStatement',
  'SequenceExpression',
  'DoWhileStatement',
  'ReturnStatement',
  'SwitchStatement',
  'TemplateLiteral',
  'ForInStatement',
  'ThrowStatement',
  'WhileStatement',
  'WithStatement',
  'ForStatement',
  'IfStatement',
  'SwitchCase',
])

/**
 * Parents whose expression slot takes only an expression as tight as a call.
 */
let callParents = new Set([
  'TSInstantiationExpression',
  'TaggedTemplateExpression',
  'TSNonNullExpression',
  'ClassDeclaration',
  'ClassExpression',
  'Decorator',
])

/**
 * Parents whose argument a line break before it cuts off: `return` and `throw`
 * end there, and `yield` yields nothing.
 */
let keywordParents = new Set([
  'ReturnStatement',
  'YieldExpression',
  'ThrowStatement',
])

/**
 * Whitespace and comments before a token.
 */
const TRIVIA_PATTERN = /^(?:\s|\/\/[^\n\r\u{2028}\u{2029}]*|\/\*[\s\S]*?\*\/)*/u

/**
 * Line break, which ends an expression before code that takes no break before
 * it.
 */
const LINE_BREAK_PATTERN = /[\n\r\u{2028}\u{2029}]/u

/**
 * Start of code that takes no line break before it: `as`, `satisfies`, a
 * non-null `!` and a postfix `++` or `--`.
 */
const NO_BREAK_BEFORE_PATTERN = /^(?:(?:as|satisfies)(?![\w$])|!(?!=)|\+\+|--)/u

/**
 * `<` that starts a JSX element when it follows one, unlike `<<` or `<=`.
 */
const OPEN_TAG_PATTERN = /^<(?![<=])/u

/**
 * Word at the start of a text.
 */
const WORD_PATTERN = /^[\w$]+/u

/**
 * Parents that keep a node at the start of the callee of a `new` when it sits
 * in the slot of the given key.
 */
let newCalleeKeys = new Map([
  ['TSNonNullExpression', 'expression'],
  ['TaggedTemplateExpression', 'tag'],
  ['MemberExpression', 'object'],
])

/**
 * An `in` operator, or at least a word `in`, in a text.
 */
const IN_PATTERN = /\bin\b/u

/**
 * Keys that hold the elements of a list, by the type of the list.
 */
let listKeys = new Map([
  ['SequenceExpression', 'expressions'],
  ['ArrayExpression', 'elements'],
  ['CallExpression', 'arguments'],
  ['NewExpression', 'arguments'],
])

/**
 * Wraps the text of an expression replacement in parentheses when, written as
 * it is in place of its node, it might not stay one expression in that slot, as
 * it does in the parentheses of the mutant switch. `b | c` in place of `b & c`
 * in `a ^ b & c` becomes `(b | c)`, since `a ^ b | c` reads `(a ^ b) | c`, and
 * `c, d` in place of `b` in `fn(b)` becomes `(c, d)`.
 *
 * A text that starts with the `+` or `-` written just before its node gets
 * parentheses, since the two would read as `++` or `--`: `-c` in place of `b`
 * in `-b` becomes `(-c)`. So does a text with `in` in the initializer of a
 * `for`, and a text whose first tokens, past comments, would make a block or a
 * declaration of the statement, the arrow body or the `export default` that it
 * starts, or whose line break before them would cut off the argument of a
 * `return`, `throw` or `yield` (see `startsWithHazard`). In TypeScript a text
 * gets them too when it would read as type arguments with an element of the
 * list around it (see `joinsTypeArguments`): `a < b` in place of `a <= b` in
 * `f(a <= b, c > (d))` becomes `(a < b)`. A slot that takes any expression,
 * such as the test of an `if`, then keeps the text. Otherwise the text gets
 * parentheses when it does not read as one expression where it stands (see
 * `readReplacementText`), when its end runs into the code after its node (see
 * `runsIntoNext`) or when its reading needs them. A reading that ends with a
 * type, such as `f<T>`, needs them as an operand of an operator and in a slot
 * tighter than an argument, where the code after the text could extend the type
 * (see `endsWithType`). Any other reading needs them by `needsGrouping` as an
 * operand of a binary or logical operator or of `as`, and by how tightly it
 * binds in any other slot (see `getSlotLevel` and `isLooser`). The text of a
 * plugin mutator and the text of a built-in one get the same parentheses, so a
 * plugin mutant that gives the mutated file of a built-in one is its duplicate:
 * `[]` in place of `[a]` in `useEffect(f, [a])` stays `[]`. The text of a
 * plugin mutator comes read, since its check reads it too; the text of a
 * built-in mutator is read here, and only when its slot needs it.
 *
 * Written in place of its node, with the spaces that keep it apart from the
 * code next to it (see `separateReplacement`), the text then gives the mutated
 * file that reports and deduplication read. A text that does not change its
 * node is kept for the no-op filter, and a node that is not an expression of
 * the runtime tree for the other checks of the replacement.
 *
 * @param replacement - Replacement a mutator returned.
 * @param file - File the node belongs to and its runtime tree.
 * @param file.parsed - Text, language and program of the file.
 * @param file.tree - Runtime tree of the file.
 * @param reading - For a plugin mutator, the expression its text reads as where
 *   it stands, or null when it reads as none (see `readReplacementText`);
 *   omitted for a built-in mutator.
 * @returns The replacement, with its text in parentheses when its slot needs
 *   them.
 */
export function groupReplacement(
  replacement: Replacement,
  file: { parsed: ParsedFile; tree: TreeIndex },
  reading?: Node | null,
): Replacement {
  let { node, text } = replacement
  let { parsed, tree } = file
  let slot = tree.slots.get(node)
  if (
    !slot ||
    slot.key === 'children' ||
    getReplacementKind(node) !== 'expression' ||
    text === parsed.text.slice(node.start, node.end)
  ) {
    return replacement
  }
  while (slot.parent?.type === 'ChainExpression') {
    slot = tree.slots.get(slot.parent)!
  }
  return needsParentheses({ slot, text, node }, file, reading) ?
      { ...replacement, text: `(${text})` }
    : replacement
}

/**
 * Tells whether the text of a replacement needs parentheses in the slot of its
 * node.
 *
 * @param written - Text of the replacement, its node and the slot of the node
 *   through `ChainExpression` parents.
 * @param written.text - Text of the replacement.
 * @param written.node - Node the text replaces.
 * @param written.slot - Slot of the node.
 * @param file - File the node belongs to and its runtime tree.
 * @param file.parsed - Text, language and program of the file.
 * @param file.tree - Runtime tree of the file.
 * @param reading - Reading of the text of a plugin mutator, or undefined for a
 *   built-in mutator, whose text is read here when the slot needs it.
 * @returns Whether the text needs parentheses.
 */
function needsParentheses(
  written: { slot: NodeSlot; text: string; node: Node },
  file: { parsed: ParsedFile; tree: TreeIndex },
  reading: undefined | Node | null,
): boolean {
  let { parent, key } = written.slot
  let { text, node } = written
  let { parsed, tree } = file
  let sign = parsed.text.charAt(node.start - 1)
  if ((sign === '+' || sign === '-') && text.startsWith(sign)) {
    return true
  }
  if (IN_PATTERN.test(text) && isInForInit(node, tree)) {
    return true
  }
  let lead = getLead(node, tree)
  if (
    (lead !== null && startsWithHazard(text, lead)) ||
    joinsTypeArguments(written, file)
  ) {
    return true
  }
  let operator = getOperator(parent!)
  let level = getSlotLevel(parent!, key)
  if (operator === null && level === SEQUENCE_LEVEL) {
    return false
  }
  let expression =
    reading === undefined ? readReplacementText(text, node, file) : reading
  if (expression === null) {
    return true
  }
  let last = getLastOperand(expression)
  if (
    ((operator !== null || level > ASSIGNMENT_LEVEL) && endsWithType(last)) ||
    runsIntoNext({ reading: expression, text, last }, parsed.text, node.end)
  ) {
    return true
  }
  return operator === null ?
      isLooser(expression, {
        newCallee: level === CALL_LEVEL && isNewCallee(written.slot, tree),
        level,
        text,
      })
    : needsGrouping(expression, operator, {
        side: key === 'right' ? 'right' : 'left',
        language: parsed.language,
      })
}

/**
 * Tells whether a text, in TypeScript, would read as type arguments with an
 * element of the nearest list around its node, a call or `new` expression, an
 * array literal or a sequence: `a < b` in place of `a <= b` in `f(a <= b, c >
 * (d))` gives `f(a < b, c > (d))`, a call with the one argument `a<b, c>(d)`,
 * and so does `c > (d)` in place of `c >= (d)` in `f(a < b, c >= (d))`. The
 * list is sought through expressions and spreads only, since a statement, an
 * object member or parentheses keep the text apart. Only a text with a `<`
 * before a `>` of its list, or with a `>` after a `<` of it, is read in the
 * list (see `readsAsList`), as oxc reads it. So a text without either is never
 * grouped, though it may let the elements around it read as type arguments
 * where its node did not: `t.x` in place of `original()` in `f(a < b,
 * original(), c > (d))` gives `f(a<b, t.x, c>(d))`. Neither is a join that only
 * the error recovery of TypeScript makes. Such a text changes the mutated file
 * that reports show and deduplication reads, not the switched one, which writes
 * a condition before it that reads as no type. So deduplication takes such a
 * mutant for the duplicate of a replacement of the list, or of a node around
 * it, that gives the same file, which only a plugin returns, though the
 * switched file runs the two differently.
 *
 * @param written - Text of the replacement, its node and the slot of the node
 *   through `ChainExpression` parents.
 * @param written.text - Text of the replacement.
 * @param written.node - Node the text replaces.
 * @param written.slot - Slot of the node.
 * @param file - File the node belongs to and its runtime tree.
 * @param file.parsed - Text, language and program of the file.
 * @param file.tree - Runtime tree of the file.
 * @returns Whether the text would join an element of its list.
 */
function joinsTypeArguments(
  written: { slot: NodeSlot; text: string; node: Node },
  file: { parsed: ParsedFile; tree: TreeIndex },
): boolean {
  let { parsed, tree } = file
  let { text, node } = written
  let opens = text.includes('<')
  let closes = text.includes('>')
  if (parsed.language !== 'typescript' || (!opens && !closes)) {
    return false
  }
  let { slot } = written
  while (listKeys.get(slot.parent!.type) !== slot.key) {
    let parent = slot.parent!
    if (
      getReplacementKind(parent) !== 'expression' &&
      parent.type !== 'SpreadElement'
    ) {
      return false
    }
    slot = tree.slots.get(parent)!
  }
  let list = slot.parent!
  let before = parsed.text.slice(list.start, node.start)
  let after = parsed.text.slice(node.end, list.end)
  if ((!opens || !after.includes('>')) && (!closes || !before.includes('<'))) {
    return false
  }
  return !readsAsList(
    before + text + after,
    { count: countListElements(list), type: list.type },
    parsed.lang,
  )
}

/**
 * Tells whether the first tokens of a text, past whitespace and comments,
 * change what a start reads as. `{` makes a statement or an arrow body a block.
 * `function`, `async function`, `class` or a decorator makes a statement a
 * declaration, and so does `let [`. All of them but `let [` make a declaration
 * after `export default` too, and TypeScript reads no decorator at the start of
 * an arrow body. A line break before the first token cuts off the argument of a
 * `return`, `throw` or `yield` that the text starts.
 *
 * @param text - Text of the replacement.
 * @param lead - Start the text is at.
 * @returns Whether the text needs parentheses at that start.
 */
function startsWithHazard(text: string, lead: Lead): boolean {
  let [trivia] = TRIVIA_PATTERN.exec(text)!
  if (lead === 'keyword') {
    return LINE_BREAK_PATTERN.test(trivia)
  }
  let rest = text.slice(trivia.length)
  if (rest.startsWith('@')) {
    return true
  }
  if (rest.startsWith('{')) {
    return lead !== 'export'
  }
  let word = WORD_PATTERN.exec(rest)?.[0] ?? ''
  let next = skipTrivia(rest.slice(word.length))
  switch (word) {
    case 'function':
    case 'class':
      return lead !== 'body'
    case 'async':
      return lead !== 'body' && WORD_PATTERN.exec(next)?.[0] === 'function'
    case 'let':
      return lead === 'statement' && next.startsWith('[')
    default:
      return false
  }
}

/**
 * Finds the lowest level of expression a slot takes without parentheses: any
 * expression in a statement, a template or a computed member, an expression as
 * tight as a call as the object of a member, a callee, a tag or a superclass, a
 * unary expression as an operand of a unary operator, a binary or logical one
 * as the test of a conditional, and anything but a sequence elsewhere, such as
 * in an argument, an element, a property value or an initializer.
 *
 * @param parent - Parent of the node.
 * @param key - Where the node sits in its parent, such as `test` or `callee`.
 * @returns A level from `SEQUENCE_LEVEL` to `CALL_LEVEL`.
 */
function getSlotLevel(parent: Node, key: string | null): number {
  switch (parent.type) {
    case 'ConditionalExpression':
      return key === 'test' ? BINARY_LEVEL : ASSIGNMENT_LEVEL
    case 'MemberExpression':
      return key === 'object' ? CALL_LEVEL : SEQUENCE_LEVEL
    case 'TSTypeAssertion':
    case 'AwaitExpression':
    case 'UnaryExpression':
      return UNARY_LEVEL
    case 'CallExpression':
    case 'NewExpression':
      return key === 'callee' ? CALL_LEVEL : ASSIGNMENT_LEVEL
    default:
      if (expressionParents.has(parent.type)) {
        return SEQUENCE_LEVEL
      }
      return callParents.has(parent.type) ? CALL_LEVEL : ASSIGNMENT_LEVEL
  }
}

/**
 * Finds the start a node is at: the start of a statement, of the body of an
 * arrow function, of an `export default` or of the argument of a `return`,
 * `throw` or `yield`, when the node begins it.
 *
 * @param node - Node the text replaces.
 * @param tree - Runtime tree of the file.
 * @returns The start, or null when the node begins none.
 */
function getLead(node: Node, tree: TreeIndex): Lead | null {
  let current = node
  for (;;) {
    let { parent, key } = tree.slots.get(current)!
    if (parent?.type === 'ExpressionStatement') {
      return 'statement'
    }
    if (key === 'body' && parent?.type === 'ArrowFunctionExpression') {
      return 'body'
    }
    if (parent?.type === 'ExportDefaultDeclaration') {
      return 'export'
    }
    if (parent && key === 'argument' && keywordParents.has(parent.type)) {
      return 'keyword'
    }
    if (parent?.start !== node.start) {
      return null
    }
    current = parent
  }
}

/**
 * Tells whether the end of a text runs into the code after its node. A JSX
 * element at its end takes a `<` after it as the start of another element, and
 * a line break after its last token, past comments, ends the expression before
 * `as`, `satisfies`, a non-null `!` or a postfix `++` or `--`, which take no
 * break before them.
 *
 * @param written - Text of the replacement, its reading and the expression the
 *   reading ends with.
 * @param written.reading - Expression the text reads as.
 * @param written.text - Text of the replacement.
 * @param written.last - Expression the reading ends with.
 * @param source - Text of the file.
 * @param end - End of the node, where the code after it starts.
 * @returns Whether the text needs parentheses before the code after its node.
 */
function runsIntoNext(
  written: { reading: Node; text: string; last: Node },
  source: string,
  end: number,
): boolean {
  let { reading, text, last } = written
  let jsx = last.type === 'JSXElement' || last.type === 'JSXFragment'
  let lead = TRIVIA_PATTERN.exec(text)![0].length
  let broken = LINE_BREAK_PATTERN.test(
    text.slice(lead + reading.end - reading.start),
  )
  if (!jsx && !broken) {
    return false
  }
  let next = skipTrivia(source.slice(end))
  return (
    (jsx && OPEN_TAG_PATTERN.test(next)) ||
    (broken && NO_BREAK_BEFORE_PATTERN.test(next))
  )
}

/**
 * Tells whether a reading of a text binds more loosely than a slot takes. The
 * object of a member, a callee or a tag also takes no optional chain, which
 * would join the chain, and no `new`, whose arguments could move. The start of
 * the callee of a `new` takes no call or tagged template either, which would
 * take the arguments of the `new` (see `isNewCallee`). A text already in
 * parentheses fits any slot.
 *
 * @param reading - Expression the text reads as.
 * @param slot - Level of the slot, whether it starts the callee of a `new` and
 *   the text.
 * @param slot.newCallee - Whether the slot starts the callee of a `new`.
 * @param slot.level - Lowest level the slot takes.
 * @param slot.text - Text of the replacement.
 * @returns Whether the reading needs parentheses in the slot.
 */
function isLooser(
  reading: Node,
  slot: { newCallee: boolean; level: number; text: string },
): boolean {
  if (reading.type === 'ParenthesizedExpression') {
    return false
  }
  let own = levels.get(reading.type) ?? CALL_LEVEL
  if (slot.level !== CALL_LEVEL) {
    return own < slot.level
  }
  return (
    own < CALL_LEVEL ||
    reading.type === 'ChainExpression' ||
    reading.type === 'NewExpression' ||
    (slot.newCallee && /[(`]/u.test(slot.text))
  )
}

/**
 * Finds the expression a reading ends with: the reading itself, or the last
 * operand of its binary or logical expression, unary operator, `await` or type
 * assertion, followed down. Code written after the reading follows it.
 *
 * @param reading - Expression the text reads as.
 * @returns The expression at the end of the reading.
 */
function getLastOperand(reading: Node): Node {
  let current = reading
  for (;;) {
    switch (current.type) {
      case 'LogicalExpression':
      case 'BinaryExpression':
        current = current.right
        break
      case 'UnaryExpression':
      case 'AwaitExpression':
        current = current.argument
        break
      case 'TSTypeAssertion':
        current = current.expression
        break
      default:
        return current
    }
  }
}

/**
 * Tells whether a node is in the initializer of a `for` statement and not in a
 * statement nested there, where an `in` operator would make the loop read as a
 * `for...in`, even inside an argument, so a text with `in` gets parentheses.
 *
 * @param node - Node the text replaces.
 * @param tree - Runtime tree of the file.
 * @returns Whether the node is in such an initializer.
 */
function isInForInit(node: Node, tree: TreeIndex): boolean {
  let current = node
  for (;;) {
    let { parent, key } = tree.slots.get(current)!
    if (parent?.type === 'ForStatement') {
      return key === 'init'
    }
    if (!parent || getReplacementKind(parent) === 'block') {
      return false
    }
    current = parent
  }
}

/**
 * Tells whether a slot starts the callee of a `new`: it is the callee, or the
 * object of a member, the tag of a tagged template or the expression of a `!`
 * that starts it. A call written there takes the arguments of the `new`: `c()`
 * in place of `b` in `new b.C()` reads `(new c()).C()`.
 *
 * @param slot - Slot of the node, through `ChainExpression` parents.
 * @param tree - Runtime tree of the file.
 * @returns Whether the slot starts the callee of a `new`.
 */
function isNewCallee(slot: NodeSlot, tree: TreeIndex): boolean {
  let current = slot
  while (
    current.parent &&
    newCalleeKeys.get(current.parent.type) === current.key
  ) {
    current = tree.slots.get(current.parent)!
  }
  return current.parent?.type === 'NewExpression' && current.key === 'callee'
}

/**
 * Tells whether the expression a reading ends with (see `getLastOperand`) is a
 * type or ends with type arguments, as in `c as T`, `a | c satisfies T`,
 * `typeof f<T>` and `new F<T>`. TypeScript reads a type operator, `?` or `<`
 * written after it as part of that type: in `a | b | d`, `c as T` in place of
 * `b` reads `a | (c as (T | d))`, and in `b + 1`, `f<T>` in place of `b` reads
 * `(f < T) > +1`.
 *
 * @param last - Expression the reading ends with.
 * @returns Whether the reading ends with a type.
 */
function endsWithType(last: Node): boolean {
  switch (last.type) {
    case 'TSInstantiationExpression':
    case 'TSSatisfiesExpression':
    case 'TSAsExpression':
      return true
    case 'NewExpression':
      return last.typeArguments?.end === last.end
    default:
      return false
  }
}

/**
 * Finds the operator of a parent whose operand `needsGrouping` judges: the
 * operator of a binary or logical expression, or `<` for `as` and `satisfies`,
 * which have the precedence of relational operators and take the expression on
 * their left.
 *
 * @param parent - Parent of the node.
 * @returns The operator, or null for another parent.
 */
function getOperator(parent: Node): string | null {
  switch (parent.type) {
    case 'TSSatisfiesExpression':
    case 'TSAsExpression':
      return '<'
    case 'LogicalExpression':
    case 'BinaryExpression':
      return parent.operator
    default:
      return null
  }
}

/**
 * Removes the whitespace and comments at the start of a text.
 *
 * @param text - Text to trim.
 * @returns The text from its first token.
 */
function skipTrivia(text: string): string {
  return text.slice(TRIVIA_PATTERN.exec(text)![0].length)
}
