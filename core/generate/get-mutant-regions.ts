import type { Program, Node } from 'oxc-parser'

import type { ScopeAnalysis } from '../../types/syntax/scope-analysis'
import type { Binding } from '../../types/syntax/binding'
import type { Mutant } from '../../types/mutant/mutant'

import { unwrapExpression } from '../tree/unwrap-expression'
import { findLastStart } from '../text/find-last-start'
import { createDigest } from '../cache/create-digest'

/**
 * Most steps that finding the regions of one file may take, each a link that a
 * region follows (see `collectRegion`), so two for each name between two
 * statements: past it, every mutant of the file gets the whole text as its
 * region, so regions that differ from statement to statement and each take in
 * most of the file, such as those of a long chain of names, cannot make the
 * work grow with the square of the number of statements.
 */
const MAX_STEPS = 200_000

/**
 * Program of a JavaScript or TypeScript file with what tells which of its
 * top-level statements use which.
 */
interface RegionProgram {
  /**
   * Scope analysis of the program.
   */
  scopes: ScopeAnalysis

  /**
   * Root of the program, whose top-level statements make up the regions.
   */
  program: Program
}

/**
 * Steps left for finding the regions of a file (see `MAX_STEPS`).
 */
interface Budget {
  /**
   * Number of steps left; below zero once the budget is spent.
   */
  left: number
}

/**
 * Finds the region of every mutant of a file, which incremental runs key the
 * cached verdicts of the mutant by (see `createRunCache`): the top-level
 * statement that holds the mutant, with every top-level statement of the file
 * that it uses, also through others: one that declares or writes a name it
 * reads or writes, an import included, or renders as a JSX element, and a
 * top-level assignment to a property of that name, such as `Menu.Item = …` for
 * `<Menu.Item />`, unless the name is only the root of the target of such an
 * assignment, so each `Foo.prototype.m = …` keeps a region of its own.
 * Statements that use each other, also through others, such as assignments to
 * properties of a name that also read it, have one region, found once for all
 * of them (see `findGroups`). Other statements of the file, such as its
 * callers, comments between statements and other files keep the region, though
 * a change there may turn a verdict, so incremental reuse is a heuristic. The
 * whole text is the region of every mutant of a component, whose template and
 * script blocks use each other's names, of a program whose names code may reach
 * where the scope analysis does not see it (see `ScopeAnalysis.opaque`), and of
 * a file whose regions would take more than `MAX_STEPS` steps.
 *
 * @param input - Mutants, text and program of the file.
 * @param input.mutants - Mutants of the file.
 * @param input.program - Program of a JavaScript or TypeScript file, or null
 *   for a component.
 * @param input.source - Text of the file the mutant ranges index into.
 * @returns Digest of the texts of the region of every mutant, by id.
 */
export function getMutantRegions(input: {
  mutants: readonly Pick<Mutant, 'start' | 'id'>[]
  program: RegionProgram | null
  source: string
}): Map<string, string> {
  let { mutants, program, source } = input
  let regions = new Map<string, string>()
  if (mutants.length === 0) {
    return regions
  }
  if (program === null || program.scopes.opaque) {
    return fillWhole(mutants, source)
  }
  let statements = program.program.body
  let budget: Budget = { left: MAX_STEPS }
  let uses = collectUses(program, statements)
  let indexes = mutants.map(mutant => findStatement(statements, mutant.start))
  let groups = findGroups(uses, indexes)
  let texts: (undefined | string)[] = []
  let digests = new Map<number, string>()
  for (let [position, mutant] of mutants.entries()) {
    let index = indexes[position]!
    let group = groups[index]!
    let digest = digests.get(group)
    if (digest === undefined) {
      let region = collectRegion(index, uses, budget)
      if (!region) {
        return fillWhole(mutants, source)
      }
      digest = createDigest(
        [...region]
          .filter(node => node < statements.length)
          .toSorted((left, right) => left - right)
          .map(statement => {
            let { start, end } = statements[statement]!
            texts[statement] ??= createDigest(source.slice(start, end))
            return texts[statement]
          }),
      )
      digests.set(group, digest)
    }
    regions.set(mutant.id, digest)
  }
  return regions
}

/**
 * Finds which top-level statements each one uses, as a graph whose first nodes
 * are the statements, by their indexes, and whose other nodes stand for names
 * of the program scope. A statement links to a node of each name it reads or
 * writes. That node links to every statement that declares or writes the name,
 * such as each overload and the implementation of a function or an assignment
 * that sets the value it reads, and to every top-level assignment to a property
 * of the name, such as `Menu.Item = function Item() {…}` for `<Menu.Item />`.
 * The name at the root of the target of such an assignment links to a second
 * node of the name, which leaves the assignments out, so assignments such as
 * `Foo.prototype.m = …` do not use each other. References include the
 * components a statement renders as JSX, such as `Header` in `<Header />` or
 * `Menu` in `<Menu.Item />`. Through the nodes of names, the graph holds about
 * one link per reference, declaration, write and assignment to a property of a
 * name, rather than one per pair of a reference and a statement of its name.
 *
 * @param program - Program with its scope analysis.
 * @param statements - Top-level statements of the program, in source order.
 * @returns Indexes of the nodes each node links to, by its index.
 */
function collectUses(
  program: RegionProgram,
  statements: readonly Node[],
): Set<number>[] {
  let owners = new Map<Binding, Set<number>>()
  let references = new Set<Node>()
  let bindings = new Set(program.scopes.bindings.values())
  for (let binding of bindings) {
    if (binding.scope === program.program) {
      owners.set(binding, new Set())
      for (let reference of binding.references) {
        references.add(reference)
      }
    }
  }
  for (let [identifier, binding] of program.scopes.bindings) {
    let statementsOfName = owners.get(binding)
    if (statementsOfName && !references.has(identifier)) {
      statementsOfName.add(findStatement(statements, identifier.start))
    }
  }
  let assigned = new Map<Binding, Set<number>>()
  let roots = new Set<Node>()
  for (let [index, statement] of statements.entries()) {
    let root = findWrittenRoot(statement)
    let binding = root && program.scopes.bindings.get(root)
    if (binding && owners.has(binding)) {
      let assignments = assigned.get(binding) ?? new Set<number>()
      assigned.set(binding, assignments.add(index))
      roots.add(root!)
    }
  }
  let uses = statements.map(() => new Set<number>())
  for (let [binding, statementsOfName] of owners) {
    for (let write of binding.writes) {
      statementsOfName.add(findStatement(statements, write.start))
    }
    let declared = uses.length
    uses.push(statementsOfName)
    let assignments = assigned.get(binding)
    let all = declared
    if (assignments) {
      all = uses.length
      uses.push(new Set([declared, ...assignments]))
    }
    for (let reference of binding.references) {
      uses[findStatement(statements, reference.start)]!.add(
        roots.has(reference) ? declared : all,
      )
    }
  }
  return uses
}

/**
 * Numbers the groups of nodes that reach each other through the links of a
 * graph, its strongly connected components, in one depth-first walk with a
 * stack of its own in place of recursion. A statement reaches every statement
 * of its group, and so does every other statement of it, so they all have one
 * region. Only the groups of the nodes that the given ones reach get a number,
 * each node once, so the work grows with the links of that part of the graph.
 *
 * @param uses - Indexes of the nodes each node links to.
 * @param starts - Nodes whose groups are needed.
 * @returns Number of the group of each node that the starts reach, by its
 *   index.
 */
function findGroups(
  uses: readonly ReadonlySet<number>[],
  starts: readonly number[],
): number[] {
  let groups: number[] = []
  let orders: number[] = []
  let lows: number[] = []
  let open: number[] = []
  let path: [number, Iterator<number>][] = []
  let count = 0

  /**
   * Gives a node the next order, puts it on the stack of open nodes and starts
   * to follow its links.
   *
   * @param node - Index of a node not reached before.
   */
  function enter(node: number): void {
    orders[node] = count
    lows[node] = count
    count += 1
    open.push(node)
    path.push([node, uses[node]!.values()])
  }

  for (let start of starts) {
    if (orders[start] === undefined) {
      enter(start)
    }
    while (path.length > 0) {
      let [node, links] = path.at(-1)!
      let link = links.next()
      if (!link.done) {
        if (orders[link.value] === undefined) {
          enter(link.value)
        } else if (groups[link.value] === undefined) {
          lows[node] = Math.min(lows[node]!, orders[link.value]!)
        }
        continue
      }
      path.pop()
      let parent = path.at(-1)?.[0]
      if (parent !== undefined) {
        lows[parent] = Math.min(lows[parent]!, lows[node]!)
      }
      if (lows[node] === orders[node]) {
        let member = open.pop()!
        groups[member] = node
        while (member !== node) {
          member = open.pop()!
          groups[member] = node
        }
      }
    }
  }
  return groups
}

/**
 * Collects a top-level statement with every node it reaches through the links
 * of the graph of `collectUses`: the statements it uses, also through others,
 * and the nodes of names on the way.
 *
 * @param index - Index of the statement.
 * @param uses - Indexes of the nodes each node links to.
 * @param budget - Steps left, one per link followed, spent in place.
 * @returns Indexes of the nodes of the region, or null when the budget runs
 *   out.
 */
function collectRegion(
  index: number,
  uses: readonly ReadonlySet<number>[],
  budget: Budget,
): Set<number> | null {
  let region = new Set([index])
  let pending = [index]
  let current = pending.pop()
  while (current !== undefined) {
    let used = uses[current]!
    budget.left -= used.size
    if (budget.left < 0) {
      return null
    }
    for (let next of used) {
      if (!region.has(next)) {
        region.add(next)
        pending.push(next)
      }
    }
    current = pending.pop()
  }
  return region
}

/**
 * Finds the name that a top-level assignment writes, or whose property it
 * writes at any depth: `Menu` in `Menu.Item = function Item() {…}` and in
 * `(Menu as Compound).Item.displayName = 'Item'`.
 *
 * @param statement - Top-level statement.
 * @returns Identifier at the root of the assignment target, or null for any
 *   other statement or target.
 */
function findWrittenRoot(statement: Node): Node | null {
  if (statement.type !== 'ExpressionStatement') {
    return null
  }
  let expression = unwrapExpression(statement.expression)
  if (expression.type !== 'AssignmentExpression') {
    return null
  }
  let root = unwrapExpression(expression.left)
  while (root.type === 'MemberExpression') {
    root = unwrapExpression(root.object)
  }
  return root.type === 'Identifier' ? root : null
}

/**
 * Gives every mutant of a file the whole text as its region.
 *
 * @param mutants - Mutants of the file.
 * @param source - Text of the file.
 * @returns Digest of the text, by the id of every mutant.
 */
function fillWhole(
  mutants: readonly Pick<Mutant, 'start' | 'id'>[],
  source: string,
): Map<string, string> {
  let whole = createDigest([source])
  return new Map(mutants.map(mutant => [mutant.id, whole]))
}

/**
 * Finds the top-level statement that holds an offset: the last one that starts
 * at or before it.
 *
 * @param statements - Top-level statements in source order, one of which holds
 *   the offset.
 * @param offset - Offset in the text of the file.
 * @returns Index of the statement.
 */
function findStatement(statements: readonly Node[], offset: number): number {
  return findLastStart(statements, offset, statement => statement.start)
}
