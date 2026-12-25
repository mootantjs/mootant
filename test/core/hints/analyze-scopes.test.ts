import type { Node } from 'oxc-parser'

import { describe, expect, it } from 'vitest'

import type { ScopeAnalysis } from '../../../types/syntax/scope-analysis'
import type { Binding } from '../../../types/syntax/binding'

import { analyzeScopes } from '../../../core/hints/analyze-scopes'
import { createTestFile } from '../../helpers/create-test-file'
import { walkTree } from '../../../core/tree/walk-tree'

/**
 * Scope analysis of a snippet with lookups by name and text.
 */
interface AnalyzedSnippet {
  /**
   * Lists the identifiers with a name, in pre-order.
   *
   * @param name - Name of the identifiers.
   * @returns The identifiers.
   */
  names(name: string): Node[]

  /**
   * Finds the first node with the text, outermost first.
   *
   * @param text - Text of the node.
   * @returns The node.
   */
  find(text: string): Node

  /**
   * Scope analysis of the snippet.
   */
  scopes: ScopeAnalysis

  /**
   * Source code the snippet was parsed from.
   */
  text: string
}

/**
 * Parses a snippet and analyzes its scopes. A snippet that does not parse fails
 * the test.
 *
 * @param source - Text of the snippet.
 * @param typeParameters - Type parameters of the component around the snippet.
 * @returns The analysis and lookups.
 */
function analyze(source: string, typeParameters?: string[]): AnalyzedSnippet {
  let { program, text } = createTestFile(source).parsed
  let nodes: Node[] = []
  walkTree(program, node => {
    nodes.push(node)
    return true
  })
  return {
    find(nodeText: string): Node {
      let found = nodes.find(
        node =>
          node.type !== 'ExpressionStatement' &&
          text.slice(node.start, node.end) === nodeText,
      )
      if (!found) {
        throw new Error(`No node with the text ${nodeText}.`)
      }
      return found
    },
    names(name: string): Node[] {
      return nodes.filter(
        node => node.type === 'Identifier' && node.name === name,
      )
    },
    scopes: analyzeScopes(program, typeParameters),
    text,
  }
}

/**
 * Resolves one identifier of a snippet.
 *
 * @param source - Text of the snippet.
 * @param name - Name of the identifier.
 * @param index - Position of the identifier among those with the name.
 * @returns Position of the identifier that declares its binding among those
 *   with the name, or null when it has no binding.
 */
function resolve(source: string, name: string, index: number): number | null {
  let { scopes, names } = analyze(source)
  let identifiers = names(name)
  let binding = scopes.bindings.get(identifiers[index]!)
  return binding ? identifiers.indexOf(binding.identifier) : null
}

/**
 * Describes the owners of a type parameter by their type and first line.
 *
 * @param scopes - Scope analysis of a snippet.
 * @param name - Name of the type parameter.
 * @param text - Text of the snippet.
 * @returns The type and the first line of the text of each owner.
 */
function describeOwners(
  scopes: ScopeAnalysis,
  name: string,
  text: string,
): string[] {
  return scopes.typeParameters.get(name)!.map(node => {
    let [line] = text.slice(node.start, node.end).split('\n', 1)
    return `${node.type} ${line}`
  })
}

/**
 * Finds the binding a name declares in a snippet.
 *
 * @param source - Text of the snippet.
 * @param name - Declared name; its first identifier must declare it.
 * @returns The binding with the snippet's text.
 */
function getBinding(
  source: string,
  name: string,
): { binding: Binding; text: string } {
  let { scopes, names, text } = analyze(source)
  return { binding: scopes.bindings.get(names(name)[0]!)!, text }
}

/**
 * Describes nodes by their type and text.
 *
 * @param nodes - Nodes to describe.
 * @param text - Text of the snippet.
 * @returns The type and the text of each node.
 */
function describeNodes(nodes: readonly Node[], text: string): string[] {
  return nodes.map(node => `${node.type} ${text.slice(node.start, node.end)}`)
}

describe('analyzeScopes', () => {
  it.each(['example.jsx', 'example.tsx'])(
    'tracks JSX tag references in source order in %s',
    filename => {
      let { sourceCode, find } = createTestFile(
        'let view = <Panel onClick={Panel}><Panel.Row /></Panel>; function Panel() {}',
        filename,
      )
      let binding = sourceCode.getBinding(find('FunctionDeclaration').id!)
      let opening = find('JSXIdentifier', 'Panel')
      expect(sourceCode.getBinding(opening)).toBe(binding)
      expect(binding!.references).toStrictEqual([
        opening,
        find('Identifier', 'Panel'),
        find('JSXIdentifier', 'Panel', 1),
        find('JSXIdentifier', 'Panel', 2),
      ])
    },
  )

  it('resolves only value names in JSX', () => {
    let { sourceCode, scopes, find } = createTestFile(
      'let div, svg, Rect, Row, _Box; let x = <_Box Row><div /><My-tag /><svg:Rect /><div.Row /></_Box>',
      'example.tsx',
    )
    expect(
      sourceCode.getBinding(find('JSXIdentifier', '_Box'))?.references,
    ).toHaveLength(2)
    expect(sourceCode.getBinding(find('JSXIdentifier', 'div', 1))?.kind).toBe(
      'let',
    )
    for (let name of ['div', 'svg', 'Rect', 'Row', 'My-tag']) {
      expect(sourceCode.getBinding(find('JSXIdentifier', name))).toBeNull()
    }
    expect(sourceCode.getBinding(find('JSXIdentifier', 'Row', 1))).toBeNull()
    expect(scopes.unresolved.size).toBe(0)
  })

  it('looks up no name for `this` in a JSX member tag', () => {
    let { sourceCode, scopes, find } = createTestFile(
      'class List { Item = () => null; render() { return <this.Item></this.Item> } }',
      'example.tsx',
    )
    expect(scopes.unresolved.size).toBe(0)
    expect(sourceCode.getBinding(find('JSXIdentifier', 'this'))).toBeNull()
    expect(sourceCode.getBinding(find('JSXIdentifier', 'this', 1))).toBeNull()
  })

  it.each([
    {
      title: 'a var used before its block declaration',
      source: 'x; { var x = 1 }',
      expected: 1,
      name: 'x',
      index: 0,
    },
    {
      source: 'function f() { x; { var x } }; x',
      title: 'a var inside a function',
      expected: 1,
      name: 'x',
      index: 0,
    },
    {
      title: 'a var outside its function',
      source: 'function f() { var x }; x',
      expected: null,
      name: 'x',
      index: 1,
    },
    {
      source: 'let a = 1; { let a = 2; a }',
      title: 'an inner block let',
      expected: 1,
      name: 'a',
      index: 2,
    },
    {
      source: 'let a = 1; { let a = 2 } a',
      title: 'an outer let after a block',
      expected: 0,
      name: 'a',
      index: 2,
    },
    {
      source: 'let p = 1; function f(p) { p }',
      title: 'a parameter shadowing a let',
      expected: 1,
      name: 'p',
      index: 2,
    },
    {
      title: 'a body var named like a parameter',
      source: 'function f(p) { var p; p }',
      expected: 0,
      name: 'p',
      index: 2,
    },
    {
      title: 'a body function named like a parameter',
      source: 'function f(p) { function p() {} p }',
      expected: 1,
      name: 'p',
      index: 2,
    },
    {
      source: 'let b = 1; function f(a = b) { let b = 2; b }',
      title: 'a parameter default beside a body let',
      expected: 0,
      name: 'b',
      index: 1,
    },
    {
      source: 'let b = 1; function f(a = b) { let b = 2; b }',
      title: 'a body let beside a parameter default',
      expected: 2,
      name: 'b',
      index: 3,
    },
    {
      source: 'let b = 1; function f(a = b) { var b }',
      title: 'a parameter default beside a body var',
      expected: 0,
      name: 'b',
      index: 1,
    },
    {
      source: 'let b = 1; function f(a = b) { function b() {} }',
      title: 'a parameter default beside a body function',
      expected: 0,
      name: 'b',
      index: 1,
    },
    {
      source: 'let b = 1; let f = (a = b) => { class b {} }',
      title: 'a parameter default beside a body class',
      expected: 0,
      name: 'b',
      index: 1,
    },
    {
      title: 'a computed key of a parameter pattern beside a body const',
      source: "let k = 'a'; function f({ [k]: v }) { const k = 1 }",
      expected: 0,
      name: 'k',
      index: 1,
    },
    {
      title: 'a default inside a parameter pattern beside a body let',
      source: 'let d = 1; function f({ v = d }) { let d }',
      expected: 0,
      name: 'd',
      index: 1,
    },
    {
      title: 'a parameter default reading an earlier parameter',
      source: 'function f(a, b = a) {}',
      expected: 0,
      name: 'a',
      index: 1,
    },
    {
      title: 'a named function expression',
      source: 'let g = function h() { h }',
      expected: 0,
      name: 'h',
      index: 1,
    },
    {
      source: 'let g = function h() {}; h',
      title: 'a function name outside',
      expected: null,
      name: 'h',
      index: 1,
    },
    {
      source: 'let c = class K { m() { K } }',
      title: 'a class expression name',
      expected: 0,
      name: 'K',
      index: 1,
    },
    {
      source: 'let c = class K {}; K',
      title: 'a class name outside',
      expected: null,
      name: 'K',
      index: 1,
    },
    {
      source: 'new A(); class A {}',
      title: 'a class declaration',
      expected: 1,
      name: 'A',
      index: 0,
    },
    {
      title: 'a function declaration',
      source: 'f(); function f() {}',
      expected: 1,
      name: 'f',
      index: 0,
    },
    {
      source: 'try {} catch (e) { e }',
      title: 'a catch parameter',
      expected: 0,
      name: 'e',
      index: 1,
    },
    {
      title: 'a catch parameter outside',
      source: 'try {} catch (e) {} e',
      expected: null,
      name: 'e',
      index: 1,
    },
    {
      title: 'a catch without a parameter',
      source: 'try {} catch { let e; e }',
      expected: 0,
      name: 'e',
      index: 1,
    },
    {
      title: 'a destructured catch parameter',
      source: 'try {} catch ({ m }) { m }',
      expected: 1,
      name: 'm',
      index: 2,
    },
    {
      source: 'for (let i = 0; i < 1; i++) { i }',
      title: 'a for loop variable',
      expected: 0,
      name: 'i',
      index: 3,
    },
    {
      title: 'a for loop variable after the loop',
      source: 'for (let i = 0; ; ) {} i',
      expected: null,
      name: 'i',
      index: 1,
    },
    {
      source: 'for (const v of v) { v }',
      title: 'a for...of variable',
      expected: 0,
      name: 'v',
      index: 2,
    },
    {
      source: 'switch (1) { case 1: let w; w }',
      title: 'a switch case declaration',
      expected: 0,
      name: 'w',
      index: 1,
    },
    {
      source: 'switch (1) { case 1: let w } w',
      title: 'a switch declaration outside',
      expected: null,
      name: 'w',
      index: 1,
    },
    {
      title: 'a switch discriminant beside a case declaration',
      source: 'let m = 0; switch (m) { default: let m = 1 }',
      expected: 0,
      name: 'm',
      index: 1,
    },
    {
      source: 'class C { static { var s } } s',
      title: 'a static block var outside',
      expected: null,
      name: 's',
      index: 1,
    },
    {
      source: 'namespace N { var n } n',
      title: 'a namespace var outside',
      expected: null,
      name: 'n',
      index: 1,
    },
    {
      title: 'a shorthand property key',
      source: 'let k = 1; ({ k })',
      expected: null,
      name: 'k',
      index: 1,
    },
    {
      title: 'a shorthand property value',
      source: 'let k = 1; ({ k })',
      expected: 0,
      name: 'k',
      index: 2,
    },
    {
      source: 'let k = 1; ({ [k]: 1 })',
      title: 'a computed key',
      expected: 0,
      name: 'k',
      index: 1,
    },
    {
      source: 'let k = 1; ({ k: 1 })',
      title: 'a non-computed key',
      expected: null,
      name: 'k',
      index: 1,
    },
    {
      title: 'a shorthand key in a pattern',
      source: 'let { k } = o; k',
      expected: null,
      name: 'k',
      index: 0,
    },
    {
      title: 'a shorthand value in a pattern',
      source: 'let { k } = o; k',
      expected: 1,
      name: 'k',
      index: 2,
    },
    {
      title: 'a member property',
      source: 'let p; o.p',
      expected: null,
      name: 'p',
      index: 1,
    },
    {
      title: 'a computed member property',
      source: 'let p; o[p]',
      expected: 0,
      name: 'p',
      index: 1,
    },
    {
      source: 'let f; class C { f = f }',
      title: 'a class field key',
      expected: null,
      name: 'f',
      index: 1,
    },
    {
      title: 'a class field initializer',
      source: 'let f; class C { f = f }',
      expected: 0,
      name: 'f',
      index: 2,
    },
    {
      source: 'let m; class C { m() {} }',
      title: 'a method key',
      expected: null,
      name: 'm',
      index: 1,
    },
    {
      source: 'let m; abstract class C { abstract m(): void }',
      title: 'an abstract method key',
      expected: null,
      name: 'm',
      index: 1,
    },
    {
      source: 'let f; abstract class C { abstract f: string }',
      title: 'an abstract field key',
      expected: null,
      name: 'f',
      index: 1,
    },
    {
      source: 'let q; class C { accessor q = 1 }',
      title: 'an accessor key',
      expected: null,
      name: 'q',
      index: 1,
    },
    {
      source: 'let l; l: for (;;) { break l }',
      title: 'a label',
      expected: null,
      name: 'l',
      index: 1,
    },
    {
      source: 'let meta; import.meta',
      title: 'a meta property',
      expected: null,
      name: 'meta',
      index: 1,
    },
    {
      source: 'declare const d: string; d',
      title: 'a declare const',
      expected: 0,
      name: 'd',
      index: 1,
    },
    {
      source: 'enum E { A } E.A',
      title: 'an enum',
      expected: 0,
      name: 'E',
      index: 1,
    },
    {
      source: 'let A; enum E { A }',
      title: 'an enum member name',
      expected: null,
      name: 'A',
      index: 1,
    },
    {
      source: 'let B = 1; enum E { A = B }',
      title: 'an enum member initializer',
      expected: 0,
      name: 'B',
      index: 1,
    },
    {
      source: 'namespace N {} N',
      title: 'a namespace',
      expected: 0,
      name: 'N',
      index: 1,
    },
    {
      source: 'declare namespace D {} D',
      title: 'a declared namespace',
      expected: null,
      name: 'D',
      index: 1,
    },
    {
      title: 'the first name of a dotted namespace',
      source: 'namespace A.B {} A',
      expected: 0,
      name: 'A',
      index: 1,
    },
    {
      source: "import x from 'm'; x",
      title: 'a default import',
      expected: 0,
      name: 'x',
      index: 1,
    },
    {
      source: "import { y as z } from 'm'; z",
      title: 'a renamed import',
      expected: 0,
      name: 'z',
      index: 1,
    },
    {
      source: "let y; import { y as z } from 'm'",
      title: 'an imported name',
      expected: null,
      name: 'y',
      index: 1,
    },
    {
      source: "import * as ns from 'm'; ns",
      title: 'a namespace import',
      expected: 0,
      name: 'ns',
      index: 1,
    },
    {
      source: "import { type T } from 'm'; T",
      title: 'a type-only specifier',
      expected: null,
      name: 'T',
      index: 2,
    },
    {
      source: "import type W from 'm'; W",
      title: 'a type-only import',
      expected: null,
      name: 'W',
      index: 1,
    },
    {
      source: "import q = require('q'); q",
      title: 'an import equals',
      expected: 0,
      name: 'q',
      index: 1,
    },
    {
      source: "import type q = require('q'); q",
      title: 'a type import equals',
      expected: null,
      name: 'q',
      index: 1,
    },
    {
      title: 'an import equals reference',
      source: 'let N; import q = N.M',
      expected: null,
      name: 'N',
      index: 1,
    },
    {
      title: 'an export specifier local',
      source: 'let a; export { a as b }',
      expected: 0,
      name: 'a',
      index: 1,
    },
    {
      source: 'let b; export { a as b }',
      title: 'an export specifier name',
      expected: null,
      name: 'b',
      index: 1,
    },
    {
      source: "let a; export { a } from 'm'",
      title: 'a re-exported name',
      expected: null,
      name: 'a',
      index: 1,
    },
    {
      source: "let ns; export * as ns from 'm'",
      title: 'a namespace re-export',
      expected: null,
      name: 'ns',
      index: 1,
    },
    {
      source: 'let a; export default a',
      title: 'a default export',
      expected: 0,
      name: 'a',
      index: 1,
    },
    {
      source: 'let T = 1; let v: T = T',
      title: 'a type annotation',
      expected: null,
      name: 'T',
      index: 1,
    },
    {
      title: 'an initializer after a type',
      source: 'let T = 1; let v: T = T',
      expected: 0,
      name: 'T',
      index: 2,
    },
    {
      source: 'let T; type A = T',
      title: 'a type alias',
      expected: null,
      name: 'T',
      index: 1,
    },
    {
      source: 'let T; interface I extends T {}',
      title: 'an interface',
      expected: null,
      name: 'T',
      index: 1,
    },
    {
      title: 'an index signature parameter, which declares itself',
      source: 'let key; class C { [key: string]: number }',
      expected: 1,
      name: 'key',
      index: 1,
    },
    {
      source: 'let x = 1; type X = typeof x',
      title: 'a type query',
      expected: 0,
      name: 'x',
      index: 1,
    },
    {
      source: 'let x = 1; type X = typeof x.y',
      title: 'a qualified type query',
      expected: null,
      name: 'x',
      index: 1,
    },
    { title: 'a global', expected: null, source: 'g', name: 'g', index: 0 },
  ])('resolves $title', ({ expected, source, index, name }) => {
    expect(resolve(source, name, index)).toBe(expected)
  })

  it('resolves the imports of a JavaScript file, which have no import kind', () => {
    let { scopes, find } = createTestFile(
      "import x, { y as z } from 'm'\nx + z",
      'example.js',
    )

    expect(scopes.bindings.get(find('Identifier', 'x', 1))?.kind).toBe('import')
    expect(scopes.bindings.get(find('Identifier', 'z', 1))?.kind).toBe('import')
  })

  it.each([
    { scope: 'Program', source: 'var x', kind: 'var', name: 'x' },
    {
      source: 'function f() { { var x } }',
      scope: 'FunctionDeclaration',
      kind: 'var',
      name: 'x',
    },
    {
      source: 'class C { static { var x } }',
      scope: 'StaticBlock',
      kind: 'var',
      name: 'x',
    },
    {
      source: 'namespace N { var x }',
      scope: 'TSModuleBlock',
      kind: 'var',
      name: 'x',
    },
    { scope: 'BlockStatement', source: '{ let x }', kind: 'let', name: 'x' },
    {
      source: 'for (const x of y);',
      scope: 'ForOfStatement',
      kind: 'const',
      name: 'x',
    },
    {
      source: 'for (let x in y);',
      scope: 'ForInStatement',
      kind: 'let',
      name: 'x',
    },
    {
      source: 'switch (1) { case 1: const x = 1 }',
      scope: 'SwitchStatement',
      kind: 'const',
      name: 'x',
    },
    {
      source: '{ using x = y }',
      scope: 'BlockStatement',
      kind: 'using',
      name: 'x',
    },
    {
      source: 'async function f() { await using x = y }',
      scope: 'FunctionDeclaration',
      kind: 'using',
      name: 'x',
    },
    {
      source: 'declare const x: string',
      scope: 'Program',
      kind: 'const',
      name: 'x',
    },
    {
      source: '{ function x() {} }',
      scope: 'BlockStatement',
      kind: 'function',
      name: 'x',
    },
    {
      source: 'declare function x(): void',
      kind: 'function',
      scope: 'Program',
      name: 'x',
    },
    {
      source: 'let f = function x() {}',
      scope: 'FunctionExpression',
      kind: 'function',
      name: 'x',
    },
    {
      source: '{ class x {} }',
      scope: 'BlockStatement',
      kind: 'class',
      name: 'x',
    },
    {
      source: 'let c = class x {}',
      scope: 'ClassExpression',
      kind: 'class',
      name: 'x',
    },
    {
      scope: 'FunctionDeclaration',
      source: 'function f(x) {}',
      kind: 'parameter',
      name: 'x',
    },
    {
      scope: 'ArrowFunctionExpression',
      source: 'let f = (x = 1) => x',
      kind: 'parameter',
      name: 'x',
    },
    {
      scope: 'ArrowFunctionExpression',
      source: 'let f = (...x) => x',
      kind: 'parameter',
      name: 'x',
    },
    {
      source: 'function f({ a: [x] }) {}',
      scope: 'FunctionDeclaration',
      kind: 'parameter',
      name: 'x',
    },
    {
      source: 'class C { constructor(private x: number) {} }',
      scope: 'FunctionExpression',
      kind: 'parameter',
      name: 'x',
    },
    {
      source: 'class C { m(x): void; m(y) {} }',
      scope: 'TSEmptyBodyFunctionExpression',
      kind: 'parameter',
      name: 'x',
    },
    {
      source: 'try {} catch (x) {}',
      scope: 'CatchClause',
      kind: 'catch',
      name: 'x',
    },
    {
      source: "import x from 'm'",
      scope: 'Program',
      kind: 'import',
      name: 'x',
    },
    { source: 'enum x {}', scope: 'Program', kind: 'enum', name: 'x' },
    {
      source: 'namespace x {}',
      kind: 'namespace',
      scope: 'Program',
      name: 'x',
    },
    { source: 'module x {}', kind: 'namespace', scope: 'Program', name: 'x' },
    {
      source: 'namespace x.y {}',
      kind: 'namespace',
      scope: 'Program',
      name: 'x',
    },
    {
      source: 'type F = (x: number) => void',
      scope: 'TSFunctionType',
      kind: 'parameter',
      name: 'x',
    },
    {
      source: 'interface I { [x: string]: number }',
      scope: 'TSIndexSignature',
      kind: 'parameter',
      name: 'x',
    },
  ])('declares $source', ({ source, scope, name, kind }) => {
    let { binding } = getBinding(source, name)
    expect(binding.kind).toBe(kind)
    expect(binding.scope.type).toBe(scope)
  })

  it.each([
    ['let x = 1', 'VariableDeclarator x = 1'],
    ['let { a: x } = o', 'VariableDeclarator { a: x } = o'],
    ['function x() {}', 'FunctionDeclaration function x() {}'],
    ['function f(x = 1) {}', 'AssignmentPattern x = 1'],
    ['function f([x]) {}', 'ArrayPattern [x]'],
    [
      'class C { constructor(public x = 1) {} }',
      'TSParameterProperty public x = 1',
    ],
    ['try {} catch (x) {}', 'CatchClause catch (x) {}'],
    ["import { y as x } from 'm'", 'ImportSpecifier y as x'],
    ['enum x { A }', 'TSEnumDeclaration enum x { A }'],
  ])('records the declaration of %s', (source, expected) => {
    let { binding, text } = getBinding(source, 'x')
    expect(describeNodes([binding.declaration], text)).toStrictEqual([expected])
  })

  it('maps every binding identifier to its binding', () => {
    let { scopes, names } = analyze('var x; var x; function f(p, { q }) {}')
    let [first, second] = names('x')
    expect(scopes.bindings.get(second!)).toBe(scopes.bindings.get(first!))
    expect(scopes.bindings.get(names('q')[1]!)?.kind).toBe('parameter')
  })

  it('declares nothing for the this parameter', () => {
    let { scopes, find } = analyze('function f(this: Window, x) { this }')
    let identifier = find('this: Window')
    expect(scopes.bindings.has(identifier)).toBe(false)
  })

  it('resolves a type query without counting it as a reference', () => {
    let { scopes, names } = analyze('let x = 1; let y: typeof x = x')
    let [declaration, query, read] = names('x')
    let binding = scopes.bindings.get(declaration!)!
    expect(scopes.bindings.get(query!)).toBe(binding)
    expect(binding.references).toStrictEqual([read])
  })

  it('records the names that no declaration binds', () => {
    let { scopes, text } = analyze(
      [
        'let a = 1',
        'a; g; h = 2; i++',
        'let t: typeof j = k',
        'o.p; ({ q: r }); label: for (;;) break label',
        'export { a as s }',
      ].join('\n'),
    )
    expect(describeNodes([...scopes.unresolved], text)).toStrictEqual([
      'Identifier g',
      'Identifier h',
      'Identifier i',
      'Identifier j',
      'Identifier k',
      'Identifier o',
      'Identifier r',
    ])
  })

  it.each([
    'type F = (value: number) => typeof value',
    'type F = new (value: number) => typeof value',
    'interface I { m(value: string): typeof value }',
    'interface I { (value: string): typeof value }',
    'interface I { new (value: string): typeof value }',
    'interface I { [value: string]: typeof value }',
    'type F = (value: number, other: typeof value) => void',
  ])('resolves a type query in %s to the parameter', source => {
    let { scopes, names } = analyze(`import { value } from 'm'\n${source}`)
    let [, , parameter, query] = names('value')
    let binding = scopes.bindings.get(query!)!

    expect(binding.identifier).toBe(parameter)
    expect(binding.kind).toBe('parameter')
    expect(binding.references).toStrictEqual([])
  })

  it.each([
    'type F = <T extends typeof value>(value: number) => T',
    'type F = new <T = typeof value>(value: number) => T',
    'interface I { m<T extends typeof value>(value: string): T }',
    'interface I { <T extends typeof value>(value: string): T }',
    'interface I { new <T extends typeof value>(value: string): T }',
    'function f<T extends typeof value>(value: number): T {}',
    'declare function f<T extends typeof value>(value: number): T',
    'let f = <T extends typeof value>(value: number): T => value',
    'let f = function <T extends typeof value>(value: number) {}',
    'class C { m<T extends typeof value>(value: number) {} }',
    'class C { m<T extends typeof value>(value: number): T\n m() {} }',
  ])(
    'resolves a type query in the type parameters of %s outside the parameters',
    source => {
      let { scopes, names } = analyze(`import { value } from 'm'\n${source}`)
      let [, local, query] = names('value')

      expect(scopes.bindings.get(query!)!.identifier).toBe(local)
    },
  )

  it.each([
    'let f = function value<T extends typeof value>(value: number) {}',
    'let c = class value<T extends typeof value> {}',
    '{ let value = 1; class C<T extends typeof value> {} }',
  ])(
    'resolves a type query in the type parameters of %s to the name before them',
    source => {
      let { scopes, names } = analyze(source)
      let [name, query] = names('value')

      expect(scopes.bindings.get(query!)!.identifier).toBe(name)
    },
  )

  it.each([
    {
      source: "import { a } from 'm'\nnamespace N { a; function f() { a } }",
      title: 'a namespace with one declaration',
      expected: [],
    },
    {
      source: [
        'namespace N { export let a = 1 }',
        'namespace N { a; b; function f() { let c = 1; c; a } }',
      ].join('\n'),
      title: 'a namespace with two declarations',
      expected: ['a 2', 'a 2'],
    },
    {
      source: [
        'namespace N {',
        '  export let [a] = o',
        '  export function f() {}',
        '  export class C {}',
        '  export import I = Q.r',
        '  export declare function d(): void',
        '  export enum E {}',
        '  export namespace M {}',
        '  export interface T {}',
        '  export type U = 1',
        '  function l() {}',
        '}',
        'namespace N { a; f; C; I; d; E; M; T; U; l; o }',
      ].join('\n'),
      expected: ['a 13', 'f 13', 'C 13', 'I 13', 'd 13', 'E 13', 'M 13'],
      title: 'the values that another declaration exports',
    },
    {
      source: [
        'declare namespace N {',
        '  let a: number',
        '  function f(): void',
        '  class C {}',
        '  enum E {}',
        '  namespace M {}',
        '  import I = Q.r',
        '  interface T {}',
        '}',
        'namespace N { a; f; C; E; M; I; T }',
      ].join('\n'),
      expected: ['a 10', 'f 10', 'C 10', 'E 10', 'M 10'],
      title: 'a namespace with an ambient declaration',
    },
    {
      source: [
        'declare namespace N { const a: number; export { a as b, a as "c" } }',
        'namespace N { a; b; c }',
        'declare namespace M { function f(): void; namespace L {} export {} }',
        'namespace M { f; L }',
      ].join('\n'),
      title:
        'export lists, which stop the exports that an ambient body implies',
      expected: ['b 2', 'c 2'],
    },
    {
      source: [
        'type O = string',
        'declare namespace N {',
        '  type T = string',
        '  interface I {}',
        '  const v: number',
        '  export type { T as a }',
        '  export { type T as b, T as c, I as d, v as e, O as g, U as f }',
        '}',
        'namespace N { a; b; c; d; e; f; g }',
      ].join('\n'),
      title: 'export lists of types',
      expected: ['e 9', 'f 9'],
    },
    {
      source: [
        'declare namespace O { namespace N { let a: number } }',
        'namespace O.N { a }',
        'declare namespace Q { namespace P { namespace N {} } }',
        'namespace Q.P { N }',
      ].join('\n'),
      title: 'namespaces nested in an ambient body',
      expected: ['a 2', 'N 4'],
    },
    {
      source: [
        'namespace N { export class {} }',
        'declare namespace N { class {} }',
        'namespace N { a }',
      ].join('\n'),
      title: 'anonymous classes',
      expected: [],
    },
    {
      source: [
        'namespace P { export namespace A { export let x = 1 } }',
        'namespace P { export namespace A { x } }',
        'namespace Q { export enum E { x = 1 } }',
        'namespace Q { export enum E { B = x } }',
      ].join('\n'),
      title: 'namespaces and enums exported from one namespace',
      expected: ['x 2', 'x 4'],
    },
    {
      source: [
        'namespace P { namespace A { export let x = 1 } }',
        'namespace Q { namespace A { x } }',
        'namespace P { enum E { x = 1 } }',
        'namespace Q { enum E { B = x } }',
      ].join('\n'),
      title: 'namespaces and enums of the same name in other scopes',
      expected: [],
    },
    {
      source:
        'namespace N { export let a = 1 }\nnamespace N { namespace M { a } }',
      title: 'a namespace inside a merged namespace',
      expected: ['a 2'],
    },
    {
      source: 'namespace A { export let x = 1 }\nnamespace A.B { x }',
      title: 'a dotted namespace merged by its first name',
      expected: ['x 2'],
    },
    {
      title: 'the next name of a dotted name',
      source: 'namespace A.B { A; B; C }',
      expected: ['B 1'],
    },
    {
      source: [
        'namespace A.B { export let x = 1 }',
        'namespace A.B { x }',
        'namespace A { x; B }',
      ].join('\n'),
      title: 'the exports of a dotted namespace',
      expected: ['x 2', 'B 3'],
    },
    {
      source: [
        'namespace N { declare namespace M {} M; function f() { M } }',
        'namespace N { M }',
        'namespace O { declare module L {} L }',
        'declare namespace K.J {}',
        'K',
      ].join('\n'),
      title: 'the names of ambient namespaces',
      expected: ['M 1', 'M 1', 'L 3', 'K 5'],
    },
    {
      source:
        'namespace N { export declare namespace M {} M }\nnamespace N { M }',
      title: 'an exported ambient namespace',
      expected: ['M 1', 'M 2'],
    },
    {
      source: 'declare global { let a: typeof b }',
      title: 'a global declaration',
      expected: ['b 1'],
    },
    {
      source: "declare module 'm' { let a: typeof b }",
      title: 'a module declared with a string',
      expected: ['b 1'],
    },
    {
      title: 'a namespace named like a module declared with a string',
      source: "declare module 'N' {}\nnamespace N { a }",
      expected: [],
    },
    {
      source: 'enum E { A = 1, B = A, C = b }',
      title: 'the members of an enum',
      expected: ['A 1'],
    },
    {
      title: 'the members of another declaration of the enum',
      source: 'enum E { A = 1 }\nenum E { B = A, C = b }',
      expected: ['A 2'],
    },
    {
      title: 'members named with a string and a template',
      source: "enum E { 'A' = 1, [`B`] = 2, C = A + B }",
      expected: ['A 1', 'B 1'],
    },
    {
      source: 'namespace E { export let A = 1 }\nenum E { B = A }',
      title: 'an enum merged with a namespace',
      expected: [],
    },
    {
      source: 'enum N { A = 1 }\nnamespace N { A }',
      title: 'a namespace merged with an enum',
      expected: [],
    },
  ])(
    'records the names that TypeScript may resolve to a member in $title',
    ({ expected, source }) => {
      let { scopes, text } = analyze(source)
      let ambiguous = [...scopes.ambiguous].map(node => {
        let line = text.slice(0, node.start).split('\n').length
        return `${text.slice(node.start, node.end)} ${line}`
      })

      expect(ambiguous).toStrictEqual(expected)
    },
  )

  it('attributes parameter default reads to the bindings outside the body', () => {
    let { scopes, names } = analyze(
      'let b = 1; function f(a = b) { var b = 2; b = 3; b }',
    )
    let [outer, read, inner, written, used] = names('b')
    expect(scopes.bindings.get(outer!)!.references).toStrictEqual([read])
    let binding = scopes.bindings.get(inner!)!
    expect(binding.references).toStrictEqual([written, used])
    expect(binding.writes).toHaveLength(1)
    expect(binding.scope.type).toBe('FunctionDeclaration')
  })

  it('records references in source order without the declaration', () => {
    let { scopes, names } = analyze('let s = 1; s; s = s + 1; s++; f(s)')
    let [declaration, ...uses] = names('s')
    expect(scopes.bindings.get(declaration!)!.references).toStrictEqual(uses)
  })

  it('records whole writes in source order', () => {
    let source = [
      'let s, o',
      '[s] = load(k + 1)',
      's += 1',
      's ||= 2',
      's++',
      '--s',
      '({ a: s } = o)',
      '[, ...s] = o',
      '[s = 1] = o',
      '(s as number) = 1',
      's! = 1',
      'for (s of o);',
      'for ([s] in o);',
      '[s, s] = o',
      'o.s = 1',
      'for (let s of o) s = 1',
      'for (o.s of o);',
    ].join(';\n')
    let { scopes, names, text } = analyze(source)
    let binding = scopes.bindings.get(names('s')[0]!)!
    expect(describeNodes(binding.writes, text)).toStrictEqual([
      'AssignmentExpression [s] = load(k + 1)',
      'AssignmentExpression s += 1',
      'AssignmentExpression s ||= 2',
      'UpdateExpression s++',
      'UpdateExpression --s',
      'AssignmentExpression { a: s } = o',
      'AssignmentExpression [, ...s] = o',
      'AssignmentExpression [s = 1] = o',
      'AssignmentExpression (s as number) = 1',
      'AssignmentExpression s! = 1',
      'Identifier s',
      'ArrayPattern [s]',
      'AssignmentExpression [s, s] = o',
    ])
  })

  it('resolves type names through their scopes, the first declaration winning', () => {
    let source = [
      'type A = string',
      'interface A {}',
      'let early: H',
      'type H = number',
      'class C {}',
      'export default class {}',
      'enum E {}',
      'let K = class K {}',
      'function f() {',
      '  type A = boolean',
      '  let inner: A',
      '}',
      'namespace N {',
      '  interface I {}',
      '}',
      'let a: A',
      'let c: C',
      'let e: E',
      'let i: I',
      'let k: K',
      'let q: N.I',
      'let u: Unknown',
    ].join('\n')
    let { scopes, text } = analyze(source)
    expect(
      Array.from(scopes.typeReferences, ([name, node]) => [
        text.slice(name.start, name.end),
        text.slice(node.start, node.end),
      ]),
    ).toStrictEqual([
      ['H', 'type H = number'],
      ['A', 'type A = boolean'],
      ['A', 'type A = string'],
      ['C', 'class C {}'],
      ['E', 'enum E {}'],
    ])
  })

  it('resolves the name of a class expression inside the class only', () => {
    let { scopes, names } = analyze(
      'type K = 1; let a = class K implements K { m(k: K) {} }; let b: K',
    )
    let [alias, own, base, inner, outer] = names('K')
    let classNode = scopes.bindings.get(own!)!.declaration

    expect(classNode.type).toBe('ClassExpression')
    expect([...scopes.typeReferences]).toStrictEqual([
      [base, classNode],
      [inner, classNode],
      [outer, expect.objectContaining({ id: alias })],
    ])
  })

  it('resolves the names of extends and implements clauses, but no root of a dotted name', () => {
    let source = [
      'interface A {}',
      'enum N { a }',
      'interface I extends A, N.B {}',
      'class C implements A, N.B {}',
    ].join('\n')
    let { scopes, names } = analyze(source)
    let [declared, ...references] = names('A')

    expect([...scopes.typeReferences.keys()]).toStrictEqual(references)
    expect(scopes.typeReferences.get(references[0]!)).toMatchObject({
      type: 'TSInterfaceDeclaration',
      id: declared,
    })
  })

  it('tells the type names that an import declares from those that nothing declares', () => {
    let source = [
      "import type { Dayjs } from 'dayjs'",
      'type Own = 1',
      'let a: Dayjs, b: Own, c: Unknown',
      'function f<Dayjs>(d: Dayjs) {}',
      'declare global { interface Day { a: Dayjs; b: Unknown } }',
    ].join('\n')
    let { scopes, names } = analyze(source)

    expect([...scopes.typeImports]).toStrictEqual([
      [names('Dayjs')[2], { source: 'dayjs', kind: 'named', name: 'Dayjs' }],
      [names('Dayjs').at(-1), null],
    ])
    expect([...scopes.unresolvedTypes]).toStrictEqual([names('Unknown')[0]])
  })

  it('hides an outer type behind the alias of a nested import only where it is in scope', () => {
    let source = [
      'type Day = string',
      'namespace N {',
      '  import Day = Api.Day',
      '  let a: Day',
      '}',
      'let b: Day',
    ].join('\n')
    let { scopes, names } = analyze(source)
    let [, , , inner, outer] = names('Day')

    expect([...scopes.typeImports]).toStrictEqual([[inner, null]])
    expect([...scopes.typeReferences.keys()]).toStrictEqual([outer])
  })

  it('hides imports behind the type parameters of a component, but no root of a dotted name', () => {
    let source = [
      "import type { Dayjs } from 'dayjs'",
      "import dayjs from 'dayjs'",
      'let a: Dayjs, b: dayjs.Dayjs, c: T, d: Unknown',
      'function f<Dayjs>() {}',
      'let e: Dayjs',
    ].join('\n')
    let { scopes, names } = analyze(source, ['Dayjs', 'dayjs', 'T'])

    expect([...scopes.typeImports]).toStrictEqual([
      [names('dayjs')[1], { source: 'dayjs', name: 'default', kind: 'named' }],
    ])
    expect([...scopes.unresolvedTypes]).toStrictEqual([names('Unknown')[0]])
    expect([...scopes.topLevelTypes.keys()]).toStrictEqual(['Dayjs', 'dayjs'])
    expect([...scopes.typeParameters.keys()]).toStrictEqual(['Dayjs'])
  })

  it('lists the type names of the top level, null for those that are no import', () => {
    let source = [
      "import type { Dayjs as Day } from 'dayjs'",
      "import * as api from './api'",
      "import legacy = require('legacy')",
      "import source wasm from './a.wasm'",
      'type A = 1',
      'interface I {}',
      'class C {}',
      'enum E {}',
      'namespace N {}',
      'declare namespace D {}',
      'const value = 1',
      'function f<T>() { type Inner = 1 }',
    ].join('\n')

    expect([...analyze(source).scopes.topLevelTypes]).toStrictEqual([
      ['Day', { source: 'dayjs', kind: 'named', name: 'Dayjs' }],
      ['api', { kind: 'namespace', source: './api', name: null }],
      ['legacy', null],
      ['wasm', null],
      ['A', null],
      ['I', null],
      ['C', null],
      ['E', null],
      ['N', null],
      ['D', null],
    ])
  })

  it('records the owners of type parameters in source order', () => {
    let source = [
      'function f<T>() {',
      '  function g<T, U>() {}',
      '}',
      'class C<T> {',
      '  m<U>() {}',
      '}',
      'interface I<T> {}',
      'type A<T> = T',
    ].join('\n')
    let { scopes, text } = analyze(source)
    expect(describeOwners(scopes, 'T', text)).toStrictEqual([
      'FunctionDeclaration function f<T>() {',
      'FunctionDeclaration function g<T, U>() {}',
      'ClassDeclaration class C<T> {',
      'TSInterfaceDeclaration interface I<T> {}',
      'TSTypeAliasDeclaration type A<T> = T',
    ])
    expect(describeOwners(scopes, 'U', text)).toStrictEqual([
      'FunctionDeclaration function g<T, U>() {}',
      'FunctionExpression <U>() {}',
    ])
  })

  it.each([
    { title: 'a direct eval', source: 'eval(code)', file: 'example.ts' },
    {
      source: 'function f() { (eval as Function)(code) }',
      title: 'a wrapped direct eval in a function',
      file: 'example.ts',
    },
    { source: 'with (scope) { x }', title: 'a with statement', file: 'a.js' },
    {
      source: 'declare function eval(code: string): unknown; eval(code)',
      title: 'a direct eval of an ambient function',
      file: 'example.ts',
    },
    {
      source: 'declare let eval: (code: string) => unknown; eval(code)',
      title: 'a direct eval of an ambient variable',
      file: 'example.ts',
    },
    {
      source: 'var eval = run; eval(code)',
      title: 'a local binding named eval',
      file: 'a.js',
    },
    {
      source: "function check(eval) { let n = ''.length; eval('n = -1') }",
      title: 'a parameter named eval',
      file: 'a.cjs',
    },
    {
      source: 'namespace N { export let x = 1 }',
      title: 'a namespace',
      file: 'example.ts',
    },
    {
      source: 'module N { export let x = 1 }',
      title: 'a module with a name',
      file: 'example.ts',
    },
    {
      source: 'namespace A.B { export let x = 1 }',
      title: 'a dotted namespace',
      file: 'example.ts',
    },
    {
      source: 'namespace N { export let x = 1 } namespace N { f(x) }',
      title: 'two bodies of a namespace',
      file: 'example.ts',
    },
    { title: 'an empty namespace', source: 'namespace N {}', file: 'a.ts' },
    {
      source: 'namespace N { export type T = 1 }',
      title: 'a namespace of types',
      file: 'example.ts',
    },
    {
      source: 'let x = 0; namespace N { declare let x: number; x = 1 }',
      title: 'an ambient let in a namespace',
      file: 'example.ts',
    },
    {
      source: 'function f() { namespace N { export let x = 1 } }',
      title: 'a namespace in a function',
      file: 'example.ts',
    },
  ])('finds the program with $title opaque', ({ source, file }) => {
    expect(createTestFile(source, file).scopes.opaque).toBe(true)
  })

  it.each([
    {
      title: 'an indirect eval',
      source: '(0, eval)(code)',
      file: 'example.ts',
    },
    {
      title: 'an eval of the global object',
      source: 'globalThis.eval(code)',
      file: 'example.ts',
    },
    { title: 'an optional eval call', source: 'eval?.(code)', file: 'a.ts' },
    { source: 'let x = run(code)', file: 'example.ts', title: 'neither' },
    {
      source: 'declare namespace N { const x: number }',
      title: 'an ambient namespace',
      file: 'example.ts',
    },
    {
      source: 'declare global { namespace NodeJS { interface Env {} } }',
      title: 'a namespace in a global augmentation',
      file: 'example.ts',
    },
    {
      source: "declare module 'm' { namespace N { const x: number } }",
      title: 'a namespace in an ambient module',
      file: 'example.ts',
    },
    {
      source:
        'declare namespace N { const x: number } declare namespace N { const y: number }',
      title: 'two ambient bodies of a namespace',
      file: 'example.ts',
    },
    {
      source: 'interface I {} type T = 1; enum E { a } class C {}',
      title: 'types, an enum and a class but no namespace',
      file: 'example.ts',
    },
  ])('does not find the program with $title opaque', ({ source, file }) => {
    expect(createTestFile(source, file).scopes.opaque).toBe(false)
  })
})
