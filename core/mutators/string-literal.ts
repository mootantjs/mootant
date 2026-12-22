import type {
  JSXOpeningElement,
  TemplateLiteral,
  StringLiteral,
  JSXAttribute,
  Node,
} from 'oxc-parser'

import type { MutatorContext } from '../../types/mutator/mutator-context'
import type { Replacement } from '../../types/mutator/replacement'
import type { SourceCode } from '../../types/source/source-code'
import type { SemanticKind } from './shared/get-semantic-kind'
import type { CoreNote } from '../../types/mutant/core-note'
import type { Mutator } from '../../types/mutator/mutator'

import { isBraceSensitiveAttribute } from '../syntax/is-brace-sensitive-attribute'
import { isPlainAttributeString } from '../text/is-plain-attribute-string'
import { readRegexArgument } from '../regex/read-regex-argument'
import { createRunContext } from './shared/create-run-context'
import { isLookupPosition } from './shared/is-lookup-position'
import { getLiteralValue } from './shared/get-literal-value'
import { getSemanticKind } from './shared/get-semantic-kind'
import { getLiteralSkip } from './shared/get-literal-skip'
import { isImplicitRole } from './shared/is-implicit-role'
import { readRegexCall } from '../regex/read-regex-call'
import { getInputType } from './shared/get-input-type'
import { getPageLevel } from './shared/get-page-level'
import { isReadChain } from '../syntax/is-read-chain'
import { isTextAria } from './shared/is-text-aria'

/**
 * Options of the string-literal mutator.
 */
interface StringLiteralOptions {
  /**
   * Whether strings in `case` labels are mutated.
   */
  caseTests: boolean
}

/**
 * Text written into an empty string or template.
 */
const FILLER = 'mootant'

/**
 * Tags of the elements whose implicit role is a landmark only at the level of
 * the page (see `getPageLevel`).
 */
let landmarkTags = new Set(['header', 'footer', 'aside'])

/**
 * Methods whose first argument is a lookup key.
 */
let lookupMethods = new Set([
  'hasOwnProperty',
  'getAttribute',
  'hasAttribute',
  'lastIndexOf',
  'startsWith',
  'endsWith',
  'includes',
  'contains',
  'indexOf',
  'getItem',
  'has',
  'get',
])

/**
 * Empties a string or the static text of a template literal, or fills an empty
 * one (catalog 4.16, T8). A template whose expressions are all plain reads
 * (`a`, `a.b`, `a?.b`, `a[0]`, `this.x`) becomes `''`, since its expressions
 * glued together are rarely a value of their own; other expressions are kept,
 * and so are those of a tagged template, which a string cannot replace. A
 * string that sets the `type` of a button, quoted or in its braces, also as a
 * branch of a conditional or the right side of a logical operator, takes the
 * other state of the button instead: `button` and `reset` become `submit`, and
 * anything else, which a button reads as `submit`, becomes `button`. Keys,
 * comparison, boolean-mode and `void` operands, `Symbol` descriptions, error
 * messages, lookup keys whose call is only tested, the type of an input that
 * stays a text input, quoted JSX attribute values other than those
 * `getAttributeSkip` changes, strings in the braces of a JSX attribute that
 * takes a state or a flag, such as `aria-sort` or `disabled` (see
 * `takesState`), or of a role that the element has anyway, such as
 * `role={'navigation'}` on a nav, the pattern and flags of `RegExp` calls the
 * regex mutators read, bare string statements, tagged templates, templates
 * without static text and (unless the `caseTests` option is set) case labels
 * are skipped, and so are mutants that another mutant owns or subsumes (branch
 * pairs, no-op callbacks, emptied `||` defaults). A skipped change follows as a
 * skipped replacement; a template without static text has nothing to change.
 */
export let stringLiteral: Mutator<StringLiteralOptions> = {
  create(context) {
    let { sourceCode } = context
    return {
      TemplateLiteral(node) {
        let { expressions, quasis } = node
        if (expressions.length === 0) {
          return changeString(node, quasis[0]!.value.cooked, context)
        }
        if (quasis.every(quasi => quasi.value.cooked === '')) {
          return []
        }
        if (
          expressions.every(isReadChain) &&
          sourceCode.getSlot(node).key !== 'quasi'
        ) {
          return mutateString(node, { value: null, text: "''" }, context)
        }
        let parts = expressions.map(
          expression => `\${${sourceCode.getText(expression)}}`,
        )
        return mutateString(
          node,
          { text: `\`${parts.join('')}\``, value: null },
          context,
        )
      },
      Literal(node) {
        if (typeof node.value !== 'string') {
          return []
        }
        return changeString(node, node.value, context)
      },
    }
  },
  meta: {
    description:
      'Empties a string or the static text of a template literal, or fills an empty one.',
    url: 'https://mootant.org/mutators/string-literal',
    defaultOptions: { caseTests: false },
  },
}

/**
 * New text of a string mutant and the value it stands for.
 */
interface StringChange {
  /**
   * Element whose `type` attribute the string sets (see `getTypeTag`); omitted
   * or null for any other string.
   */
  tag?: TypedTag | null

  /**
   * New string value, or null for a template with expressions, whose change is
   * judged by its text.
   */
  value: string | null

  /**
   * Replacement text.
   */
  text: string
}

/**
 * Element whose `type` attribute a string sets, by its tag.
 */
type TypedTag = 'button' | 'input'

/**
 * Decides whether string-literal skips the change of a string (catalog 4.16):
 * tagged templates, keys, case labels unless the `caseTests` option is set,
 * bare string statements, quoted JSX attribute values and strings in the braces
 * of a JSX attribute (see `getAttributeSkip`), `Symbol` descriptions, the
 * arguments of `RegExp` calls the regex mutators read, the rules all literal
 * mutators share, an emptied lookup key whose call is only tested (O8), and the
 * type of an input that is a text input and stays one: an input reads an empty
 * or unknown type as `text`.
 *
 * @param node - String literal or template literal.
 * @param change - New text and value.
 * @param context - Mutator context of the file.
 * @returns Rule and reason of the skip, or null when the mutant is emitted.
 */
function getStringSkip(
  node: TemplateLiteral | StringLiteral,
  change: StringChange,
  context: MutatorContext<StringLiteralOptions>,
): CoreNote | null {
  let { sourceCode, options, syntax } = context
  let { parent, key } = syntax.getContextSlot(node)
  let { value, text, tag } = change
  if (sourceCode.getSlot(node).key === 'quasi') {
    return {
      reason: 'the text of a tagged template belongs to its tag',
      rule: 'tagged-template',
    }
  }
  if (key === 'key') {
    return { reason: 'property keys are not mutated', rule: 'property-key' }
  }
  if (parent?.type === 'SwitchCase' && !options.caseTests) {
    return {
      reason: 'case labels are mutated only with the caseTests option',
      rule: 'case-label',
    }
  }
  if (parent?.type === 'ExpressionStatement') {
    return {
      reason: 'a bare string statement, such as a directive, is not mutated',
      rule: 'bare-string',
    }
  }
  let attribute = getValueAttribute(node, context)
  let attributeSkip = attribute && getAttributeSkip(attribute, node, context)
  if (attributeSkip) {
    return attributeSkip
  }
  if (
    parent?.type === 'CallExpression' &&
    isSymbolCall(parent.callee, context)
  ) {
    return {
      reason: 'it only changes the description of a symbol',
      rule: 'symbol-description',
    }
  }
  let regexSkip = getRegexArgumentSkip(node, context)
  if (regexSkip) {
    return regexSkip
  }
  let runContext = createRunContext(context)
  if (value === null) {
    return getLiteralSkip(node, { change: { text } }, runContext)
  }

  /**
   * Skips an emptied lookup key whose call is only tested (O8), and the type of
   * an input that is a text input, which the new value keeps.
   *
   * @returns Rule and reason of the skip, or null.
   */
  function getOwnSkip(): CoreNote | null {
    if (value === '' && isTestedLookupKey(node, context)) {
      return {
        reason:
          'an empty lookup key only makes a tested lookup constant, as another mutator does',
        rule: 'O8',
      }
    }
    if (
      tag === 'input' &&
      getInputType(String(getLiteralValue(node))) === 'text'
    ) {
      return {
        reason:
          'an input with an empty or unknown type is a text input, which this input already is',
        rule: 'default-option',
      }
    }
    return null
  }
  return getLiteralSkip(node, { change: { value }, getOwnSkip }, runContext)
}

/**
 * Decides whether string-literal skips the change of a string that can be the
 * value of a JSX attribute (see `getValueAttribute`). A role that the element
 * has anyway (see `isImplicitRole`), quoted or in braces, is skipped as
 * equivalent (see `getImplicitRoleSkip`): an empty role gives the element its
 * implicit role. In braces it skips, as noise, a string of an attribute that
 * takes a state (see `takesState`), such as `aria-current={x ? 'page' :
 * undefined}` or `aria-sort={'ascending'}`, as it skips their quoted values:
 * the React types allow an empty string for none of them, and ARIA reads an
 * empty state as the default of its attribute. Any other string in braces is
 * changed. Of the quoted values it changes only one that the table gives as a
 * text, a destination or the type of an input or a button, and not an empty
 * one. The values of the other attributes, such as a class or a title, and the
 * quoted states and flags of the table, such as `aria-expanded="true"`, are
 * skipped as noise. A value of the table is skipped when the mutant switch
 * would change its meaning by moving it into braces: when a compiler may then
 * read it another way (see `isBraceSensitiveAttribute`), a guess about the
 * compiler that reads the file, and when JSX and JavaScript read its text
 * differently (see `isPlainAttributeString`). Any other quoted role is left to
 * jsx-element, whose removal of the attribute gives the element its implicit
 * role just as an empty role does, unless the element cannot carry that removal
 * (see `getJsxHost`); in a Solid program, where no quoted value of a built-in
 * element moves into braces, the core skips it as invalid instead (see
 * `collectCandidates`).
 *
 * @param attribute - Attribute whose value the string can be.
 * @param node - The quoted value of the attribute, or a string in its braces.
 * @param context - Mutator context of the file.
 * @returns Rule and reason of the skip, or null when the string is mutated.
 */
function getAttributeSkip(
  attribute: JSXAttribute,
  node: TemplateLiteral | StringLiteral,
  context: MutatorContext<StringLiteralOptions>,
): CoreNote | null {
  let { sourceCode, syntax } = context
  let element = sourceCode.getParent(attribute) as JSXOpeningElement
  let kind = getSemanticKind(attribute, element, sourceCode)
  let value = getLiteralValue(node)
  if (
    kind === 'role' &&
    typeof value === 'string' &&
    value !== '' &&
    isImplicitRole(value, element, sourceCode)
  ) {
    return getImplicitRoleSkip(element, sourceCode)
  }
  if (attribute.value !== node) {
    return takesState(attribute, kind) ?
        {
          reason:
            'it only changes the state a JSX attribute takes from a string in braces',
          rule: 'jsx-attribute',
        }
      : null
  }
  if (value === '' || !kind || kind === 'state' || kind === 'flag') {
    return {
      reason: 'it only changes the quoted value of a JSX attribute',
      rule: 'jsx-attribute',
    }
  }
  if (isBraceSensitiveAttribute(attribute, element)) {
    return {
      reason:
        "Mootant cannot switch a mutant on for a quoted JSX attribute value that a compiler such as Solid's reads another way once it is in braces",
      rule: 'invalid-target',
      heuristic: true,
    }
  }
  if (!isPlainAttributeString(context.sourceCode.getText(node))) {
    return {
      reason:
        'Mootant cannot switch a mutant on for a quoted JSX attribute value with a backslash, a control character such as a line break, or a character reference',
      rule: 'invalid-target',
    }
  }
  if (kind === 'role' && syntax.getJsxHost(attribute)) {
    return {
      reason:
        "it gives the element its implicit role, as jsx-element's removal of the attribute does",
      by: { mutator: 'jsx-element', node: attribute },
      rule: 'implicit-role',
    }
  }
  return null
}

/**
 * Skips the pattern and the flags of a call of `RegExp` that the regex mutators
 * read (catalog 4.16): an emptied pattern matches everything, which the mutants
 * of the conditions that test the match already cover, and the flags of a known
 * pattern belong to regex-flag when it runs (catalog 2.7). A template pattern
 * with an expression other than a plain read stays mutated: emptying it keeps
 * the expressions, so the pattern is not empty and regex-pattern changes only
 * its edge anchors. The flags of such a template, whose flags regex-flag does
 * not change, stay mutated too.
 *
 * @param node - String literal or template literal.
 * @param context - Mutator context of the file.
 * @returns Rule and reason of the skip, or null.
 */
function getRegexArgumentSkip(
  node: TemplateLiteral | StringLiteral,
  context: MutatorContext,
): CoreNote | null {
  let { parent, index, key } = context.syntax.getContextSlot(node)
  let call =
    key === 'arguments' && parent ? readRegexCall(parent, context) : null
  if (call === null) {
    return null
  }
  if (index === 0) {
    if (
      node.type === 'TemplateLiteral' &&
      !node.expressions.every(isReadChain)
    ) {
      return null
    }
    return {
      reason:
        'an empty RegExp pattern matches everything, which acts like a test of the match forced to true',
      rule: 'regex-argument',
    }
  }
  let source = readRegexArgument(call, context.sourceCode.text)
  let owner = { mutator: 'regex-flag', node: call.flagsNode! }
  if (
    source &&
    !source.dynamic &&
    createRunContext(context).runs(owner, { mutator: 'string-literal', node })
  ) {
    return {
      reason: 'regex-flag changes the flags of RegExp',
      rule: 'regex-argument',
    }
  }
  return null
}

/**
 * Tells whether a string is a lookup key whose emptiness only makes the lookup
 * constant where the call's value is tested (catalog 4.16 and 5.2, O8): the
 * first argument of a lookup method, or the second argument of `Object.hasOwn`,
 * when the call is in a boolean context, a boolean-mode or comparison operand,
 * a boolean result or the source of a local that a boolean result returns. The
 * owner of that position already makes the decision constant.
 *
 * @param node - String that would be emptied.
 * @param context - Mutator context of the file.
 * @returns Whether the empty key belongs to the owner of the position.
 */
function isTestedLookupKey(node: Node, context: MutatorContext): boolean {
  let { syntax } = context
  let { parent: call, index } = syntax.getContextSlot(node)
  if (call?.type !== 'CallExpression') {
    return false
  }
  let path = syntax.getMemberPath(call.callee)
  let callee = syntax.unwrapExpression(call.callee)
  let isKey =
    (index === 0 &&
      callee.type === 'MemberExpression' &&
      !callee.computed &&
      lookupMethods.has(callee.property.name)) ||
    (index === 1 && path?.join('.') === 'Object.hasOwn')
  return isKey && isLookupPosition(call, context)
}

/**
 * Finds the JSX attribute whose value a string can be: the attribute of a
 * quoted value, or the attribute whose braces hold the string, also as a branch
 * of a conditional or the right operand of a logical operator, where it can be
 * the value too, through parentheses and TypeScript wrappers.
 *
 * @param node - String literal or template literal.
 * @param context - Mutator context of the file.
 * @returns The attribute, or null for a string that is no value of one.
 */
function getValueAttribute(
  node: TemplateLiteral | StringLiteral,
  context: MutatorContext,
): JSXAttribute | null {
  let { syntax } = context
  let { parent, key } = syntax.getContextSlot(node)
  while (
    (key !== 'test' && parent?.type === 'ConditionalExpression') ||
    (key === 'right' && parent?.type === 'LogicalExpression')
  ) {
    ;({ parent, key } = syntax.getContextSlot(parent))
  }
  if (parent?.type === 'JSXExpressionContainer') {
    ;({ parent } = syntax.getContextSlot(parent))
  }
  return parent?.type === 'JSXAttribute' ? parent : null
}

/**
 * Builds the change of a string without expressions: its value emptied, or the
 * filler for an empty string. The type of a button takes the other state of the
 * button instead: `button` and `reset` become `submit`, and anything else,
 * which a button reads as `submit`, becomes `button`.
 *
 * @param node - String literal or template literal without expressions.
 * @param original - Value of the string; null for a template with an invalid
 *   escape, which counts as text.
 * @param context - Mutator context of the file.
 * @returns The mutant or the skipped mutant.
 */
function changeString(
  node: TemplateLiteral | StringLiteral,
  original: string | null,
  context: MutatorContext<StringLiteralOptions>,
): Replacement[] {
  let quote = context.sourceCode.text[node.start]!
  let tag = getTypeTag(node, context)
  let value = original === '' ? FILLER : ''
  if (tag === 'button') {
    value =
      ['button', 'reset'].includes(String(original).toLowerCase()) ? 'submit'
      : 'button'
  }
  return mutateString(
    node,
    { text: `${quote}${value}${quote}`, value, tag },
    context,
  )
}

/**
 * Finds the input or the button whose `type` attribute a string sets, as its
 * quoted value or in its braces (see `getValueAttribute`). The attribute must
 * be the `type` of the table of `getSemanticKind`.
 *
 * @param node - String literal or template literal without expressions.
 * @param context - Mutator context of the file.
 * @returns Tag of the element, or null for any other string.
 */
function getTypeTag(
  node: TemplateLiteral | StringLiteral,
  context: MutatorContext,
): TypedTag | null {
  let { sourceCode } = context
  let attribute = getValueAttribute(node, context)
  if (
    attribute?.name.type !== 'JSXIdentifier' ||
    attribute.name.name !== 'type'
  ) {
    return null
  }
  let element = sourceCode.getParent(attribute) as JSXOpeningElement
  if (getSemanticKind(attribute, element, sourceCode) !== 'type') {
    return null
  }
  return sourceCode.getText(element.name) as TypedTag
}

/**
 * Builds the skip of a role that the element has anyway (see `isImplicitRole`),
 * as equivalent: an empty role gives the element its implicit role. The skip
 * rests on a guess about where the element is rendered when it is a header, a
 * footer or an aside that is a landmark only because no element around it in
 * the source decides it (see `getPageLevel`), as at the root of a component,
 * which an article may hold.
 *
 * @param element - Opening tag that holds the role.
 * @param sourceCode - Source and parent links.
 * @returns Rule and reason of the skip.
 */
function getImplicitRoleSkip(
  element: JSXOpeningElement,
  sourceCode: SourceCode,
): CoreNote {
  let guessed =
    landmarkTags.has(sourceCode.getText(element.name)) &&
    getPageLevel(element, sourceCode) === null
  return {
    reason:
      'it gives the element its implicit role, which the element already has',
    rule: 'default-option',
    ...(guessed && { heuristic: true }),
  }
}

/**
 * Builds the mutant of a string, skipped when a rule of catalog 4.16 applies.
 *
 * @param node - String literal or template literal.
 * @param change - New text and value.
 * @param context - Mutator context of the file.
 * @returns The mutant or the skipped mutant.
 */
function mutateString(
  node: TemplateLiteral | StringLiteral,
  change: StringChange,
  context: MutatorContext<StringLiteralOptions>,
): Replacement[] {
  let { text } = change
  let skip = getStringSkip(node, change, context)
  return [skip ? { text, skip, node } : { text, node }]
}

/**
 * Tells whether a JSX attribute takes a state rather than a text, so that a
 * string in its braces only sets that state: an ARIA attribute that holds no
 * text or ids (see `isTextAria`), on any element or component, `aria-hidden` of
 * an icon and the attributes inside an `<svg>` element included, or a state or
 * a flag of the table of `getSemanticKind`. Such an ARIA attribute takes a
 * token, `true` or `false`, or a number.
 *
 * @param attribute - Attribute whose braces hold the string.
 * @param kind - Kind of the attribute in the table of `getSemanticKind`, or
 *   null when the table does not have it.
 * @returns Whether the attribute takes a state.
 */
function takesState(
  attribute: JSXAttribute,
  kind: SemanticKind | null,
): boolean {
  let { name } = attribute
  if (name.type === 'JSXIdentifier' && name.name.startsWith('aria-')) {
    return !isTextAria(name.name)
  }
  return kind === 'state' || kind === 'flag'
}

/**
 * Tells whether a callee is the identifier `Symbol`, whose argument is only a
 * description (catalog 4.16, NOISE).
 *
 * @param callee - Callee of a call.
 * @param context - Mutator context of the file.
 * @returns Whether the call creates a symbol.
 */
function isSymbolCall(callee: Node, context: MutatorContext): boolean {
  let inner = context.syntax.unwrapExpression(callee)
  return inner.type === 'Identifier' && inner.name === 'Symbol'
}
