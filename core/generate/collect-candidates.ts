import type { JSXOpeningElement, CallExpression, Node } from 'oxc-parser'

import type { RegisteredSkipRule } from '../../types/mutant/registered-skip-rule'
import type { TemplateExpression } from '../../types/source/template-expression'
import type { RegisteredMutator } from '../../types/mutator/registered-mutator'
import type { SkippedCandidate } from '../../types/mutant/skipped-candidate'
import type { MutantCandidate } from '../../types/mutant/mutant-candidate'
import type { PresetSettings } from '../../types/config/preset-settings'
import type { ActiveMutator } from '../../types/mutator/active-mutator'
import type { SyntaxHelpers } from '../../types/syntax/syntax-helpers'
import type { SourceRange } from '../../types/source/source-range'
import type { Replacement } from '../../types/mutator/replacement'
import type { ListRemoval } from '../../types/mutant/list-removal'
import type { SkipRuleId } from '../../types/mutant/skip-rule-id'
import type { ParsedFile } from '../../types/source/parsed-file'
import type { SourceCode } from '../../types/source/source-code'
import type { MutantHost } from '../../types/mutant/mutant-host'
import type { IgnoreRule } from '../../types/mutant/ignore-rule'
import type { Diagnostic } from '../../types/mutant/diagnostic'
import type { TreeIndex } from '../../types/syntax/tree-index'
import type { TypeHints } from '../../types/hints/type-hints'
import type { TextEdit } from '../../types/source/text-edit'
import type { SkipNote } from '../../types/mutant/skip-note'
import type { CoreNote } from '../../types/mutant/core-note'

import { createDeclarationCheck } from '../syntax/create-declaration-check'
import { getComponentFramework } from '../parser/get-component-framework'
import { getListRemovalRange } from '../text/get-list-removal-range'
import { groupJoinedElements } from '../text/group-joined-elements'
import { resolveRelativeId } from '../plugins/resolve-relative-id'
import { isWholeJsxElement } from '../syntax/is-whole-jsx-element'
import { getThrownMessage } from '../plugins/get-thrown-message'
import { getSourcePosition } from '../text/get-source-position'
import { findCompilerPins } from '../syntax/find-compiler-pins'
import { isPluginMutator } from '../plugins/is-plugin-mutator'
import { isValuePosition } from '../syntax/is-value-position'
import { readReplacementText } from './read-replacement-text'
import { readLiteralType } from '../syntax/read-literal-type'
import { placeJsxReplacement } from './place-jsx-replacement'
import { validateReplacement } from './validate-replacement'
import { isSolidProgram } from '../syntax/is-solid-program'
import { isIntrinsicTag } from '../syntax/is-intrinsic-tag'
import { findClosestName } from '../text/find-closest-name'
import { findIgnoreRule } from '../ignore/find-ignore-rule'
import { getReplacementKind } from './get-replacement-kind'
import { parseExpression } from '../text/parse-expression'
import { findReferenceHost } from './find-reference-host'
import { getScopePath } from '../identity/get-scope-path'
import { getContextSlot } from '../tree/get-context-slot'
import { groupReplacement } from './group-replacement'
import { fitTemplateText } from './fit-template-text'
import { findListRemoval } from './find-list-removal'
import { nameNodeType } from '../text/name-node-type'
import { getMutantSite } from './get-mutant-site'
import { skipRules } from '../skips/skip-rules'
import { isRecord } from '../plugins/is-record'
import { editText } from '../text/edit-text'
import { getSlot } from '../tree/get-slot'
import { pickFocus } from './pick-focus'

/**
 * Scope path of every candidate of a template.
 */
const TEMPLATE_SCOPE = '<template>'

/**
 * Most copies of one literal that removals which replace the whole literal may
 * take; above it, none of them becomes a mutant, so the switched file and the
 * reports hold at most this many copies of the literal for them. It also bounds
 * the children of an element or fragment, apart from white space and empty
 * braces, whose changes take copies of it: above it, no change of a child that
 * the host of the parent carries becomes a mutant.
 */
const MAX_LITERAL_COPIES = 8

/**
 * Skip of a replacement in a timer delay.
 */
const TIMER_DELAY_SKIP: CoreNote = {
  reason: 'it only changes a timer delay',
  rule: 'timer-delay',
}

/**
 * Note of the removal of an argument of a call that the mutant switch cannot
 * wrap where it stands, such as the operand of `delete`, or of an optional
 * chain that it cannot wrap as a callee or a tag: the mutator asks for a valid
 * removal that the switch cannot host there.
 */
const UNWRAPPED_CALL_SKIP: CoreNote = {
  reason:
    'the mutant switch cannot wrap the call the argument is removed from where it stands',
  rule: 'invalid-target',
}

/**
 * Skip of a change of a JSX node that no element or fragment around it can
 * host, such as JSX in the operand of `delete` (see `getJsxHost`).
 */
const NO_JSX_HOST_SKIP: CoreNote = {
  reason:
    'Mootant cannot switch a mutant on in JSX that is neither a value nor a child of other JSX, such as the operand of delete',
  rule: 'invalid-target',
}

/**
 * Skip of a change that the mutant switch hosts in new JSX braces in a Solid
 * program, at a quoted attribute value of a built-in element. Solid's compiler
 * writes a quoted value into the template of the element and sets a value in
 * braces in an effect that runs after refs and directives, so the attribute
 * would change its time even with no mutant on. A component gets a prop in
 * braces as a getter, which reads the same.
 */
const SOLID_ATTRIBUTE_SKIP: CoreNote = {
  reason:
    'Mootant cannot switch a mutant on in a quoted attribute value of a built-in element: Solid writes it into the template, and the code that switches mutants on into code that runs after refs',
  rule: 'invalid-target',
  heuristic: true,
}

/**
 * Skip of a change that the mutant switch hosts in new JSX braces in a Solid
 * program, at an element or fragment among children. Solid's compiler builds a
 * child element into the template of its parent, and inserts a child in braces
 * after a marker or passes it to a component as a function, even with no mutant
 * on.
 */
const SOLID_CHILD_SKIP: CoreNote = {
  reason:
    'Mootant cannot switch a mutant on at a child element: Solid inserts a child in braces after a marker, or passes it to a component as a function',
  rule: 'invalid-target',
  heuristic: true,
}

/**
 * Skip of a change of a constant that stands alone in JSX braces in a Solid
 * program, such as `{'Save'}` among children or `type={'email'}` on a built-in
 * element. Solid's compiler reads such a constant as it reads a quoted value,
 * and the switch around it as code, which it runs after refs or passes to a
 * component as a function. A constant prop of a component is kept: the
 * component gets the switch as a getter, which reads the same.
 */
const SOLID_CONSTANT_SKIP: CoreNote = {
  reason:
    'Mootant cannot switch a mutant on at a constant in JSX braces: Solid compiles it as it compiles a quoted value, and the code that switches mutants on as code that runs later',
  rule: 'invalid-target',
  heuristic: true,
}

/**
 * Violation of a change of a plugin mutator that the mutant switch hosts in
 * braces at an element or fragment among children, when the change parses but
 * does not read as exactly one element or fragment, such as a text that closes
 * the element around it.
 */
const CHILD_TEXT_VIOLATION =
  'returned a text that does not leave one JSX element or fragment in place of a JSX child.'

/**
 * Violation of a change of a plugin mutator that would take a copy of an
 * element or fragment with many children, when its text does not read as JSX
 * children in place of the child, such as a text that closes the parent.
 */
const CHILDREN_TEXT_VIOLATION =
  'returned a text that does not parse as JSX children in place of a JSX child.'

/**
 * Skip of the removal of an argument of a `super` call. The mutant switch would
 * wrap the call in an expression, and TypeScript and oxc then initialize
 * parameter properties and fields before it, which throws.
 */
const SUPER_CALL_SKIP: CoreNote = {
  reason:
    'the mutant switch cannot wrap a super call: compilers would initialize fields before it',
  rule: 'invalid-target',
}

/**
 * What the candidates of one file are collected from.
 */
interface CollectInput {
  /**
   * Code of a template in source order, or null for a script; null when
   * omitted.
   */
  expressions?: readonly TemplateExpression[] | null

  /**
   * Active mutators in canonical order.
   */
  mutators: readonly ActiveMutator[]

  /**
   * Nodes that only the synthetic module of a template has, or null for a
   * script; null when omitted.
   */
  hosts?: ReadonlySet<Node> | null

  /**
   * Ignore rules of the file, which decide the status of each candidate.
   */
  rules: readonly IgnoreRule[]

  /**
   * Shared parts of the mutator contexts.
   */
  services: MutatorServices

  /**
   * Parsed file.
   */
  parsed: ParsedFile

  /**
   * Whether skipped replacements are collected.
   */
  skipped: boolean

  /**
   * Runtime tree of the file.
   */
  tree: TreeIndex
}

/**
 * Parts of every mutator context that all mutators of a file share.
 */
interface MutatorServices {
  /**
   * Tells whether a mutant of the mutator with the given full id placed at the
   * start of the range will run (see `getMutantSite`).
   */
  isActive(id: string, range: SourceRange): boolean

  /**
   * Resolved settings of the preset, frozen.
   */
  settings: Readonly<PresetSettings>

  /**
   * Tells whether the preset turned on the mutator with the given full id.
   */
  isEnabled(id: string): boolean

  /**
   * Text, comments, tree and text builders of the file.
   */
  sourceCode: SourceCode

  /**
   * Questions about the syntactic position of a node.
   */
  syntax: SyntaxHelpers

  /**
   * What is known about the runtime types of expressions.
   */
  hints: TypeHints
}

/**
 * Candidates of one file and the problems of its mutators.
 */
interface CandidateCollection {
  /**
   * Accepted replacements in the order the visitors returned them.
   */
  candidates: MutantCandidate[]

  /**
   * Replacements that were not accepted, in the order they were found: those a
   * visitor marked as skipped, invalid ones, those in a timer delay and,
   * without the `timeouts` setting, those of a value that advances a loop.
   * Empty unless requested.
   */
  skipped: SkippedCandidate[]

  /**
   * Mutator errors: a throwing `create` or visitor, or an invalid replacement.
   */
  diagnostics: Diagnostic[]
}

/**
 * Visitor of one mutator for one node type.
 */
interface VisitorEntry {
  /**
   * Visitor function as the mutator returned it.
   */
  visit(node: Node, parent: Node | null): readonly Replacement[]

  /**
   * Mutator that returned the visitor.
   */
  registered: ActiveMutator
}

/**
 * Runs the active mutators over the runtime tree of a file. Each mutator
 * creates its visitors once, in rank order; then every dispatched node is
 * passed, in pre-order, to the visitors registered for its type. Each returned
 * replacement is validated and becomes a candidate with its kind, scope path,
 * solitary ranges, the `countsForSolitary` it gives, if any, and ignore rule,
 * which ignore directives decide where it is placed (see `getMutantSite`). A
 * throwing `create` or visitor and an invalid replacement, such as one with a
 * `countsForSolitary` other than true or false, become mutator errors and cost
 * only that mutator, visit or replacement. A replacement that would move code
 * its framework compiler reads where it stands, such as a Svelte rune call, the
 * name of a rune or a Vue compiler macro, or that replaces a node inside the
 * JSX element, call or tagged template of a build-time macro, such as `<Trans>`
 * or `<fbt>`, short of the whole of it, is dropped, and so is the removal of an
 * argument from a Svelte rune whose number of arguments the compiler checks
 * (see `CompilerPin.only`). A replacement that only changes a literal in the
 * delay of a known timer call, such as `1000` turned into `1001`, or that
 * removes such a delay from the end of its call, is skipped as noise, even when
 * its visitor skipped it for another rule, unless the removed delay is not a
 * number and a promise timer rejects it; a replacement there that touches a
 * name, a member read, a call or a guard stays a candidate. Without the
 * `timeouts` setting, a replacement of the value that advances a loop is
 * dropped, except a removed `?.`: optional-chaining decides that itself, since
 * only it knows which link it removes. A replacement that a visitor marks as
 * skipped is never validated and never becomes a candidate; on request it is
 * collected with its rule, like dropped and invalid replacements, so that
 * skipped replacements never change the candidates. Its rule and its `by` are
 * checked in every run: the rule is one of the skip rules of the mutator's
 * plugin, else a built-in rule (see `findSkipRule`), and `by`, when given, has
 * a mutator id and a node; a skip with any other rule or `by` is a mutator
 * error, and its replacement is dropped. Rules of the collection itself, such
 * as a timer delay, are built-in rules whatever the mutator. In a template only
 * expressions are replaced: a replacement of a statement, a declaration or a
 * node of the synthetic module around the template code is dropped without a
 * trace, and every candidate has the scope `<template>`. A replacement in a Vue
 * template is fitted into the attribute value or the interpolation around it,
 * or skipped when it cannot be.
 *
 * A replacement of a plugin mutator is invalid too when its text, as the
 * mutator returned it, does not parse where the mutant switch writes it: an
 * expression inside parentheses, a statement list inside braces, read in the
 * language of the file and in the function around the node (see
 * `readReplacementText`). The texts of built-in mutators are not checked.
 *
 * A replacement that leaves a name or a member in place of a callee or a tag,
 * or a name in place of the operand of `typeof`, is hosted around the whole
 * call, tagged template or `typeof`, since a conditional expression there would
 * give them only a value (see `findReferenceHost`). It is then dropped where a
 * replacement of the whole call would be, as with a Vue compiler macro in the
 * arguments of the call.
 *
 * A change of a JSX attribute, opening tag or child is hosted by an element or
 * fragment, with the replaced node as its default focus (see
 * `placeJsxReplacement`); the host takes the same checks as any expression. A
 * change that no element or fragment can host, such as JSX in the operand of
 * `delete`, is skipped. A change of a plugin mutator that an element or
 * fragment among children hosts, which the switch writes in braces, must leave
 * exactly one element or fragment there; any other is a mutator error. A change
 * of a child that the host of its parent carries, such as the removal of an
 * element or fragment, a new text or a changed expression container, takes a
 * copy of the parent; when the parent has more than eight children apart from
 * white space and empty braces, none of those changes becomes a candidate, and
 * each is skipped as the child with the text of the mutator, without a copy.
 * The text of a plugin mutator is still checked there, without the copy, as the
 * children of a fragment where the child stands, so a text that does not read
 * as JSX children, such as one that closes the parent, is a mutator error
 * whatever the size of the parent. In a Solid program (see `isSolidProgram`) a
 * change that the switch would host in new JSX braces is skipped, even with no
 * mutant on: at a quoted attribute value of a built-in element, which Solid's
 * compiler writes into the template while it sets a value in braces after refs,
 * and at an element or fragment among children, which it inserts after a marker
 * or passes to a component as a function. So is a change of a constant that
 * stands alone in JSX braces among children or in an attribute of a built-in
 * element, which the compiler reads as it reads a quoted value. A component
 * gets a prop in braces as a getter, which reads the same, and JSX at the root
 * of a value needs no braces: both keep their changes. Such a change that its
 * visitor skips as left to another mutant, under a rule of the `owned`
 * category, such as the quoted role that string-literal leaves to jsx-element,
 * takes the Solid skip instead, since Mootant could not switch it on there
 * either.
 *
 * A replacement with an empty text for an element of an array literal, a member
 * of an object literal or an argument of a call or `new` removes that element
 * with the comma next to it (see `findListRemoval` and `getListRemovalRange`).
 * The candidate of a narrowed removal replaces only the element with its comma,
 * with the element as its focus, and is hosted with the other removals of its
 * literal. A removal of an element or a member that is not narrowed replaces
 * the whole literal instead, which takes a copy of the literal per removal;
 * when a literal has more than eight such removals, none of them becomes a
 * candidate, and each is skipped in the narrowed shape, without a copy. The
 * removal of an argument replaces the call, or the optional chain around it,
 * with the text of that node without the argument, has the argument as its
 * focus and is hosted as an expression. In TypeScript a removal puts
 * parentheses around the elements before the removed one that it would join
 * into type arguments with the elements after it, so `f(a < b, x + 1, c > (d))`
 * without `x + 1` gives `f((a < b), c > (d))` (see `groupJoinedElements`); the
 * candidate of a narrowed removal then starts at the first of them, so that it
 * gives the same file as the removal that replaces the whole literal. The
 * removal of an argument of a `super` call is skipped, since the switch would
 * wrap the call in an expression, and so is the removal of an argument of a
 * call that the switch cannot wrap where it stands, such as the operand of
 * `delete`, both without a mutator error. Every check that looks at the
 * replaced node, such as the template filter, the compiler pins of Svelte and
 * Vue and loop advances, looks at the literal or the call of a removal, as it
 * does for a replacement of the whole node. In a Vue template, a removal that
 * would join the text around it into the delimiter of the template code is
 * skipped.
 *
 * @param input - Mutators, parsed file, runtime tree, ignore rules and shared
 *   context services.
 * @returns Candidates in emission order, mutator errors and skipped
 *   replacements.
 */
export function collectCandidates(input: CollectInput): CandidateCollection {
  /**
   * Range and text that a replacement gives its candidate, with how the mutant
   * switch would host it; the kind is null when it cannot.
   */
  type Change = ({ focus?: TextEdit; kind: null } | MutantHost) & TextEdit

  let { services, parsed, rules, tree } = input
  let lang: 'js' | 'ts' = parsed.language === 'typescript' ? 'ts' : 'js'
  let diagnostics: Diagnostic[] = []
  let candidates: MutantCandidate[] = []
  let skipped: SkippedCandidate[] = []

  /**
   * Keeps a replacement that is not accepted, when skipped replacements are
   * requested.
   *
   * @param registered - Mutator that returned the replacement.
   * @param change - Range, text, kind and focus of the replacement.
   * @param note - Reason and justifying mutant of the skip, with the rule it
   *   names; a justifying mutator written with `./` gets the full id of the
   *   plugin of the mutator (see `resolveRelativeId`).
   */
  function keepSkipped(
    registered: RegisteredMutator,
    change: Change,
    note: { rule: RegisteredSkipRule } & Omit<SkipNote, 'rule'>,
  ): void {
    if (input.skipped) {
      let { rule, by } = note
      skipped.push({
        by:
          by ?
            {
              mutator: resolveRelativeId(by.mutator, registered.id),
              start: by.node.start,
              id: null,
            }
          : null,
        heuristic: rule.heuristic || note.heuristic === true,
        emission: skipped.length,
        category: rule.category,
        start: change.start,
        reason: note.reason,
        kind: change.kind,
        text: change.text,
        end: change.end,
        rule: rule.id,
        registered,
        ...pickFocus(change),
      })
    }
  }
  /**
   * Keeps a replacement that the collection does not accept, under a built-in
   * rule whatever the mutator, when skipped replacements are requested.
   *
   * @param registered - Mutator that returned the replacement.
   * @param change - Range, text, kind and focus of the replacement.
   * @param note - Built-in rule and reason of the skip.
   */
  function skip(
    registered: RegisteredMutator,
    change: Change,
    note: CoreNote,
  ): void {
    keepSkipped(registered, change, {
      ...note,
      rule: { ...skipRules[note.rule], id: note.rule },
    })
  }
  /**
   * Reads what a replacement writes: the range and text of its node, grouped
   * for its slot (see `groupReplacement`), or, for a removal, the element with
   * the comma next to it and an empty text when the removal is narrowed, else
   * the node the removal replaces, the literal, the call or the optional chain
   * around the call, without the element. Either way the elements that the
   * removal would join into TypeScript type arguments get parentheses (see
   * `groupJoinedElements`), and the range of a narrowed removal then starts at
   * the first of them. The removal of an argument has the argument as its
   * focus, whatever the mutator gives. The text of a plugin mutator, a
   * removal's included, is read where it stands first (see
   * `readReplacementText`), once for the grouping and the check of the text.
   *
   * @param registered - Mutator that returned the replacement.
   * @param replacement - Replacement the visitor returned.
   * @param removal - Removal the replacement asks for, or null.
   * @returns Range, text and how the change is hosted, with the reading of the
   *   text of a plugin mutator, which is undefined for a built-in mutator and a
   *   narrowed removal.
   */
  function readChange(
    registered: ActiveMutator,
    replacement: Replacement,
    removal: ListRemoval | null,
  ): { reading: undefined | Node | null; change: Change } {
    let { start, end } = replacement.node
    if (removal !== null && removal.kind !== 'argument' && removal.narrow) {
      let removed = getListRemovalRange(parsed, removal.list, removal.index)
      let groups = groupJoinedElements(parsed, removal.list, removal.index)
      let range: SourceRange = {
        start: groups[0]?.start ?? removed.start,
        end: removed.end,
      }
      return {
        change: {
          text: editText(parsed, range, [{ ...removed, text: '' }, ...groups]),
          list: { start: removal.list.start, end: removal.list.end },
          focus: { text: '', start, end },
          kind: removal.kind,
          ...range,
        },
        reading: undefined,
      }
    }
    let written: Replacement =
      removal === null ? replacement : (
        {
          text: editText(parsed, removal.target, [
            {
              ...getListRemovalRange(parsed, removal.list, removal.index),
              text: '',
            },
            ...groupJoinedElements(parsed, removal.list, removal.index),
          ]),
          ...(removal.kind === 'argument' && {
            focus: { text: '', start, end },
          }),
          node: removal.target,
        }
      )
    let reading =
      isPluginMutator(registered.id) ?
        readReplacementText(written.text, written.node, { parsed, tree })
      : undefined
    let { node, text } = groupReplacement(written, { parsed, tree }, reading)
    return {
      change: {
        kind: getReplacementKind(node),
        start: node.start,
        end: node.end,
        text,
        ...pickFocus(written),
      },
      reading,
    }
  }
  /**
   * Reads the change of a JSX replacement that is not written on a host: the
   * replaced node with the text of the mutator, which no element or fragment
   * can host, or which changes a child that would take a copy of a parent with
   * many children, such as an element or a text removed from it.
   *
   * @param proposal - Replacement the visitor returned.
   * @param lifted - The replacement on the host of the parent, whose focus the
   *   change of such a child keeps, or null for a change without a host.
   * @returns Range, text and focus of the change; the kind of the change of a
   *   child is `expression`, and the kind of a change without a host is null.
   */
  function readWrittenChange(
    proposal: Replacement,
    lifted: Replacement | null,
  ): Change {
    let { start, end } = proposal.node
    return {
      ...pickFocus(lifted ?? proposal),
      kind: lifted ? 'expression' : null,
      text: proposal.text,
      start,
      end,
    }
  }
  /**
   * Tells whether a replacement only changes a literal in a timer delay: the
   * value of the replaced node only reaches the delay of a known timer call,
   * the node is a literal-only expression, and the replacement either is one
   * too, with a value of the same type, such as `1000` turned into `1001` or
   * `60 * 1000` into `60 / 1000`, or removes the delay from the end of the
   * call: any delay of a callback timer, which reads it as a number, such as
   * `'10'` from `setTimeout(run, '10')`, or a number delay of a promise timer.
   * Its mutant can only change how long the timer waits. A removed string delay
   * of a promise timer is not one: the timer rejects it, and without it the
   * timer waits.
   *
   * @param node - Replaced node, or the removed argument.
   * @param text - Text written in place of the node, or null for a removed
   *   argument that ends its call; an argument after it would take its place
   *   and change more than the wait.
   * @returns Whether the replacement is skipped as a timer delay.
   */
  function isTimerDelay(node: Node, text: string | null): boolean {
    let { syntax } = services
    if (!syntax.isRuntimeNode(node) || !syntax.isTimerDelay(node)) {
      return false
    }
    let type = readLiteralType(node)
    if (type === null) {
      return false
    }
    if (text === null) {
      let call = services.sourceCode.getParent(node) as CallExpression
      return type === 'number' || syntax.readTimerCall(call)?.delay === 1
    }
    let written = parseExpression(text, lang)
    return written !== null && readLiteralType(written) === type
  }
  /**
   * Fits the text of a change into the Vue template code around it: the text
   * itself, or, for a narrowed removal, the two characters that the deletion
   * joins, the last one written before the code after the removal and the first
   * one of that code. The parentheses that a removal writes around the elements
   * before it (see `groupJoinedElements`) join nothing, and the rest of its
   * text is already in the template.
   *
   * @param change - Range, text and kind of the change.
   * @param delimiter - Text that ends the template code around the change.
   * @returns The text to write, or why it cannot be written.
   */
  function fitChange(
    change: Change,
    delimiter: NonNullable<TemplateExpression['delimiter']>,
  ): ReturnType<typeof fitTemplateText> {
    if (change.kind !== 'element' && change.kind !== 'property') {
      return fitTemplateText(change.text, delimiter, lang)
    }
    let joint =
      (parsed.text.slice(change.start - 1, change.start) + change.text).slice(
        -1,
      ) + parsed.text.slice(change.end, change.end + 1)
    let fit = fitTemplateText(joint, delimiter, lang)
    return fit.kind === 'fit' ? { text: change.text, kind: 'fit' } : fit
  }
  /**
   * Finds why Solid's compiler would not run a change as listed, were the file
   * a Solid program: the mutant switch would put new JSX braces around a quoted
   * attribute value of a built-in element or around an element or fragment
   * among children, or a conditional in place of a constant that stands alone
   * in JSX braces among children or in an attribute of a built-in element.
   *
   * @param target - Node the change replaces.
   * @returns The skip of the change in a Solid program, or null when Solid runs
   *   it as listed.
   */
  function getSolidNote(target: Node): CoreNote | null {
    let { parent, key } = tree.slots.get(target)!
    if (target.type === 'JSXElement' || target.type === 'JSXFragment') {
      return key === 'children' ? SOLID_CHILD_SKIP : null
    }
    if (
      target.type !== 'Literal' &&
      (target.type !== 'TemplateLiteral' || target.expressions.length > 0)
    ) {
      return null
    }
    if (parent?.type === 'JSXAttribute') {
      return isBuiltInAttribute(tree, parent) ? SOLID_ATTRIBUTE_SKIP : null
    }
    let container = getContextSlot(tree, target).parent
    if (container?.type !== 'JSXExpressionContainer') {
      return null
    }
    let slot = tree.slots.get(container)!
    return (
        slot.parent?.type !== 'JSXAttribute' ||
          isBuiltInAttribute(tree, slot.parent)
      ) ?
        SOLID_CONSTANT_SKIP
      : null
  }
  /**
   * Tells whether the program is a Solid program (see `isSolidProgram`),
   * deciding it once, when a change first needs it.
   *
   * @returns Whether Solid's compiler builds the JSX of the program.
   */
  function isSolid(): boolean {
    solid ??= isSolidProgram(parsed, tree)
    return solid
  }
  /**
   * Tells whether the text of a change of a child of an element or fragment
   * reads as JSX children where the child stands: as the children of a
   * fragment, in the language of the file and in the function around the child
   * (see `readReplacementText`). The copy of the parent that the change takes
   * reads it the same way, so the check needs no copy.
   *
   * @param proposal - Replacement of a JSX text, an expression container, an
   *   element or fragment among children, or the self-closing tag of such an
   *   element.
   * @returns Whether the text leaves the children of the parent whole.
   */
  function readsAsChildren(proposal: Replacement): boolean {
    let text = `<>${proposal.text}</>`
    return isWholeJsxElement(
      readReplacementText(text, proposal.node, { parsed, tree }),
      text,
    )
  }
  /**
   * Turns one replacement of a visit into a candidate, or into a skipped
   * replacement when it is not accepted; in a template, a replacement of a host
   * or of anything but an expression is dropped without a trace.
   *
   * @param registered - Mutator whose visitor returned the replacement.
   * @param node - Visited node, which a mutator error is reported at.
   * @param proposal - Replacement the visitor returned.
   */
  function addReplacement(
    registered: ActiveMutator,
    node: Node,
    proposal: Replacement,
  ): void {
    let placed =
      proposal.node.type.startsWith('JSX') ?
        placeJsxReplacement(proposal, { parsed, tree })
      : { replacement: proposal, copies: null }
    let replacement = placed.replacement ?? proposal
    let removal = findListRemoval(tree, replacement, svelteTemplate)
    let target = removal?.target ?? replacement.node
    if (
      hosts !== null &&
      (hosts.has(target) || getReplacementKind(target) !== 'expression')
    ) {
      return
    }
    let copied: 'element' | 'literal' | null = null
    if (
      removal !== null &&
      removal.kind !== 'argument' &&
      !removal.narrow &&
      removal.copies > MAX_LITERAL_COPIES
    ) {
      copied = 'literal'
      removal = { ...removal, narrow: true }
    }
    if (placed.copies !== null && placed.copies > MAX_LITERAL_COPIES) {
      copied = 'element'
    }
    let { reading, change } =
      copied !== 'element' && placed.replacement ?
        readChange(registered, replacement, removal)
      : {
          change: readWrittenChange(
            proposal,
            copied === 'element' ? replacement : null,
          ),
          reading: undefined,
        }
    let delayed =
      removal?.kind === 'argument' ?
        removal.index === removal.list.arguments.length - 1 &&
        isTimerDelay(replacement.node, null)
      : isTimerDelay(target, change.text)
    if (replacement.skip) {
      let { rule: name, by } = replacement.skip
      let rule = findSkipRule(registered, name)
      if (rule === null) {
        diagnostics.push(
          createMutatorError(
            parsed,
            node,
            describeUnknownRule(registered, name),
          ),
        )
      } else if (!isJustifierNote(by)) {
        diagnostics.push(
          createMutatorError(
            parsed,
            node,
            `Mutator "${registered.id}" returned a skip whose by is not { mutator, node }.`,
          ),
        )
      } else if (delayed) {
        skip(registered, change, TIMER_DELAY_SKIP)
      } else {
        let solidNote =
          rule.category === 'owned' && tree.slots.has(target) ?
            getSolidNote(target)
          : null
        if (solidNote !== null && isSolid()) {
          skip(registered, change, solidNote)
        } else {
          keepSkipped(registered, change, { ...replacement.skip, rule })
        }
      }
      return
    }
    if (removal?.kind === 'argument' && removal.list.callee.type === 'Super') {
      skip(registered, change, SUPER_CALL_SKIP)
      return
    }
    if (removal?.kind === 'argument' && !isValuePosition(tree, target)) {
      skip(registered, change, UNWRAPPED_CALL_SKIP)
      return
    }
    if (!placed.replacement) {
      skip(registered, change, NO_JSX_HOST_SKIP)
      return
    }
    let empty =
      removal === null &&
      replacement.text === '' &&
      change.kind === 'expression' &&
      tree.slots.has(target)
    let violation =
      empty ?
        describeEmptyText(tree, target)
      : validateReplacement(
          tree,
          target,
          replacement === proposal ? change : (
            { ...change, original: proposal.node }
          ),
        )
    if (
      violation === null &&
      copied === 'element' &&
      isPluginMutator(registered.id) &&
      !readsAsChildren(proposal)
    ) {
      violation = CHILDREN_TEXT_VIOLATION
    }
    if (
      violation === null &&
      reading !== undefined &&
      reading !== null &&
      isJsxChild(tree, target) &&
      !isWholeJsxElement(reading, change.text)
    ) {
      violation = CHILD_TEXT_VIOLATION
    }
    if (violation === null && removal === null && reading === null) {
      violation = `returned a text that does not parse as ${change.kind === 'block' ? 'a statement list inside braces' : 'an expression inside parentheses'} in place of its node.`
    }
    let counts: unknown = replacement.countsForSolitary
    if (
      violation === null &&
      counts !== undefined &&
      typeof counts !== 'boolean'
    ) {
      violation =
        'returned a replacement whose countsForSolitary is not true or false.'
    }
    if (violation !== null) {
      diagnostics.push(
        createMutatorError(
          parsed,
          node,
          `Mutator "${registered.id}" ${violation}`,
        ),
      )
      skip(registered, empty ? { ...change, text: '' } : change, {
        reason: `the mutator ${violation.slice(0, -1)}`,
        rule: 'invalid-target',
      })
      return
    }
    let hosted =
      change.kind === 'expression' ?
        findReferenceHost(
          { text: change.text, node: target },
          { parsed, tree },
          reading,
        )
      : null
    let { start, end } = hosted ?? target
    let replaced = proposal.node
    let pin = pins.find(entry =>
      entry.inside ?
        entry.start <= replaced.start &&
        replaced.end <= entry.end &&
        replaced.end - replaced.start < entry.end - entry.start
      : start <= entry.start &&
        entry.end <= end &&
        entry.region.start <= start &&
        end <= entry.region.end &&
        (entry.only === undefined ||
          (entry.only === 'argument' ?
            removal?.kind === 'argument'
          : change.kind === 'expression')),
    )
    if (pin) {
      skip(registered, change, {
        rule: 'compiler-macro',
        reason: pin.reason,
      })
      return
    }
    let solidNote = getSolidNote(target)
    if (solidNote !== null && isSolid()) {
      skip(registered, change, solidNote)
      return
    }
    let delimiter = input.expressions?.findLast(
      expression => expression.start <= start,
    )?.delimiter
    let fit =
      delimiter === undefined ?
        { kind: 'fit' as const, text: change.text }
      : fitChange(change, delimiter)
    if (fit.kind === 'unfit') {
      skip(registered, change, {
        rule: 'template-text',
        reason: fit.reason,
      })
      return
    }
    if (delayed) {
      skip(registered, change, TIMER_DELAY_SKIP)
      return
    }
    if (
      !services.settings.timeouts &&
      registered.id !== 'optional-chaining' &&
      services.syntax.isLoopAdvanceValue(target)
    ) {
      skip(registered, change, {
        reason:
          'it changes the value that advances a loop, so it may keep the loop running forever',
        rule: 'loop-advance',
      })
      return
    }
    if (copied === 'literal') {
      skip(registered, change, {
        reason: `removing it takes a copy of the whole literal, which Mootant does not make for a literal with more than ${MAX_LITERAL_COPIES} such ${change.kind === 'element' ? 'elements' : 'members'}`,
        rule: 'literal-copies',
      })
      return
    }
    if (copied === 'element') {
      skip(registered, change, {
        reason: `${proposal.text === '' ? 'removing' : 'changing'} it takes a copy of the element or fragment it is a child of, which Mootant does not make for one with more than ${MAX_LITERAL_COPIES} children apart from white space and empty braces`,
        rule: 'literal-copies',
      })
      return
    }
    let host: MutantHost =
      change.kind === 'element' || change.kind === 'property' ?
        { focus: change.focus, kind: change.kind, list: change.list }
      : {
          kind: change.kind!,
          ...(hosted && { host: hosted }),
          ...pickFocus(change),
        }
    let site = getMutantSite(change)
    candidates.push({
      ignoreRule: findIgnoreRule(rules, {
        line: getSourcePosition(parsed.lineStarts, site).line,
        mutator: registered.id,
        start: site,
      }),
      scope: hosts === null ? getScopePath(tree, target) : TEMPLATE_SCOPE,
      ...(replacement.countsForSolitary !== undefined && {
        countsForSolitary: replacement.countsForSolitary,
      }),
      solitary: getSolitaryRanges(replacement.solitary),
      emission: candidates.length,
      start: change.start,
      end: change.end,
      text: fit.text,
      registered,
      ...host,
    })
  }
  let solid: boolean | null = null
  let pins = findCompilerPins(tree, parsed.file, {
    isDeclared: createDeclarationCheck(
      tree,
      services.sourceCode,
      input.expressions,
    ),
    sourceCode: services.sourceCode,
  })
  let hosts = input.hosts ?? null
  let svelteTemplate =
    hosts !== null && getComponentFramework(parsed.file) === 'svelte'
  let table = createVisitorTable(input, diagnostics)

  for (let node of tree.order) {
    let entries = table.get(node.type)
    if (!entries) {
      continue
    }
    let { parent } = getSlot(tree, node)
    for (let { registered, visit } of entries) {
      let replacements: readonly Replacement[]
      try {
        replacements = visit(node, parent)
      } catch (error) {
        diagnostics.push(
          createMutatorError(
            parsed,
            node,
            `Mutator "${registered.id}" failed on ${node.type}: ${getThrownMessage(error)}`,
          ),
        )
        continue
      }
      for (let replacement of replacements) {
        addReplacement(registered, node, replacement)
      }
    }
  }

  return { diagnostics, candidates, skipped }
}

/**
 * Creates the visitors of every mutator, in rank order, and files them by node
 * type. The context of a mutator answers `isEnabled` and `isActive` for an id
 * that it writes with `./` as for the full id of its plugin (see
 * `resolveRelativeId`). A mutator whose `create` throws gets a mutator error
 * without a position and registers no visitor.
 *
 * @param input - Active mutators, parsed file and shared context services.
 * @param diagnostics - Mutator errors of the file; a throwing `create` adds
 *   one.
 * @returns Visitors by node type, in mutator order.
 */
function createVisitorTable(
  input: Pick<CollectInput, 'mutators' | 'services' | 'parsed'>,
  diagnostics: Diagnostic[],
): Map<string, VisitorEntry[]> {
  let { services, mutators, parsed } = input
  let table = new Map<string, VisitorEntry[]>()
  for (let registered of mutators) {
    let visitors: Record<string, VisitorEntry['visit']>
    try {
      visitors = registered.mutator.create({
        ...services,
        isActive: (id, range) =>
          services.isActive(resolveRelativeId(id, registered.id), range),
        isEnabled: id =>
          services.isEnabled(resolveRelativeId(id, registered.id)),
        options: registered.options,
        id: registered.id,
        file: parsed.file,
      })
    } catch (error) {
      diagnostics.push(
        createMutatorError(
          parsed,
          null,
          `Mutator "${registered.id}" failed while preparing the file: ${getThrownMessage(error)}`,
        ),
      )
      continue
    }
    for (let [type, visit] of Object.entries(visitors)) {
      let entries = table.get(type)
      if (!entries) {
        entries = []
        table.set(type, entries)
      }
      entries.push({ registered, visit })
    }
  }
  return table
}

/**
 * Words the error of a skip whose rule is unknown or not a string, with the
 * closest rule its mutator may name, also for a rule written with a namespace,
 * or, for a mutator of a plugin, where to declare the rule.
 *
 * @param registered - Mutator whose visitor returned the skip.
 * @param rule - Rule the skip gives, as the visitor returned it.
 * @returns Sentences that name the mutator and the rule.
 */
function describeUnknownRule(
  registered: RegisteredMutator,
  rule: unknown,
): string {
  let skip = `Mutator "${registered.id}" returned a skip`
  if (typeof rule !== 'string') {
    return `${skip} whose rule is not a string.`
  }
  let message = `${skip} with the unknown rule "${rule}".`
  let closest = findClosestName(rule.slice(rule.lastIndexOf('/') + 1), [
    ...(registered.skipRules?.keys() ?? []),
    ...Object.keys(skipRules),
  ])
  if (closest !== null) {
    return `${message} Did you mean "${closest}"?`
  }
  if (registered.skipRules) {
    return `${message} Declare it in the skipRules of its plugin.`
  }
  return message
}

/**
 * Words the error of an empty text for an expression that no list holds: the
 * value of a JSX attribute goes with its attribute, and no other expression is
 * removed by an empty text.
 *
 * @param tree - Runtime tree of the file.
 * @param target - Expression the empty text replaces.
 * @returns The violation, worded to follow `Mutator "<id>" `.
 */
function describeEmptyText(tree: TreeIndex, target: Node): string {
  if (
    (target.type === 'JSXElement' || target.type === 'JSXFragment') &&
    tree.slots.get(target)!.parent!.type === 'JSXAttribute'
  ) {
    return `returned an empty text for a ${target.type} node that is the value of a JSX attribute; replace the JSXAttribute with an empty text to remove it.`
  }
  return `returned an empty text for ${nameNodeType(target.type)} node; only a JSX attribute or child, an element of an array literal, a member of an object literal or an argument of a call or \`new\` is removed with an empty text.`
}

/**
 * Builds a mutator error of the file.
 *
 * @param parsed - Parsed file.
 * @param node - Visited node the error is reported at, or null for an error
 *   without a position.
 * @param message - Sentence that names the mutator and the problem.
 * @returns Error diagnostic with the code `mutator-error`.
 */
function createMutatorError(
  parsed: ParsedFile,
  node: Node | null,
  message: string,
): Diagnostic {
  let position =
    node === null ? null : getSourcePosition(parsed.lineStarts, node.start)
  return {
    column: position?.column ?? null,
    line: position?.line ?? null,
    code: 'mutator-error',
    file: parsed.file,
    severity: 'error',
    message,
  }
}

/**
 * Finds the rule that a skip of a mutator names: one of the skip rules of its
 * plugin, else a built-in rule.
 *
 * @param registered - Mutator whose visitor returned the skip.
 * @param name - Rule the skip gives, as the visitor returned it.
 * @returns The rule with its full id, or null when the mutator may not name it.
 */
function findSkipRule(
  registered: RegisteredMutator,
  name: unknown,
): RegisteredSkipRule | null {
  if (typeof name !== 'string') {
    return null
  }
  let own = registered.skipRules?.get(name)
  if (own) {
    return own
  }
  if (!Object.hasOwn(skipRules, name)) {
    return null
  }
  return { ...skipRules[name as SkipRuleId], id: name }
}

/**
 * Tells whether the `by` of a skip that a visitor returned has the shape the
 * core reads: omitted, null, or a mutator id with the node its mutant
 * replaces.
 *
 * @param by - Value of `by`, as the visitor returned it.
 * @returns Whether the value is omitted, null or such an object.
 */
function isJustifierNote(by: unknown): boolean {
  if (by === undefined || by === null) {
    return true
  }
  if (!isRecord(by)) {
    return false
  }
  let { mutator, node } = by
  return (
    typeof mutator === 'string' &&
    isRecord(node) &&
    typeof node['start'] === 'number'
  )
}

/**
 * Turns the solitary nodes of a replacement into ranges.
 *
 * @param nodes - Nodes whose effect the mutant removes as a whole, if any.
 * @returns Their ranges, or null when the replacement names none.
 */
function getSolitaryRanges(
  nodes: readonly Node[] | undefined,
): SourceRange[] | null {
  if (!nodes || nodes.length === 0) {
    return null
  }
  return nodes.map(({ start, end }) => ({ start, end }))
}

/**
 * Tells whether a node is an element or fragment among JSX children, which the
 * mutant switch hosts in braces.
 *
 * @param tree - Runtime tree of the file.
 * @param node - Node a change replaces.
 * @returns Whether the node is such a child.
 */
function isJsxChild(tree: TreeIndex, node: Node): boolean {
  return (
    (node.type === 'JSXElement' || node.type === 'JSXFragment') &&
    tree.slots.get(node)!.key === 'children'
  )
}

/**
 * Tells whether an attribute belongs to a built-in element (see
 * `isIntrinsicTag`). Solid's compiler reads a capitalized tag with a hyphen as
 * a component, whose props this check takes for attributes too.
 *
 * @param tree - Runtime tree.
 * @param attribute - JSX attribute.
 * @returns Whether the tag of its element names a built-in element.
 */
function isBuiltInAttribute(tree: TreeIndex, attribute: Node): boolean {
  let element = tree.slots.get(attribute)!.parent as JSXOpeningElement
  return isIntrinsicTag(element.name)
}
