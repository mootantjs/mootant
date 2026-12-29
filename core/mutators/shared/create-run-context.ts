import type { Node } from 'oxc-parser'

import type { MutatorContext } from '../../../types/mutator/mutator-context'

/**
 * Mutator context with the test that decides whether a mutant justifies
 * skipping a candidate. The shared plans take it, so one rule serves both the
 * redundancy skips and the static ownership checks.
 */
export interface RunContext extends MutatorContext {
  /**
   * Tells whether a mutant counts as running when it justifies skipping a
   * candidate.
   *
   * @param justifier - Mutant that would make the candidate redundant.
   * @param candidate - Mutant whose skip is decided.
   * @returns Whether the justifying mutant counts.
   */
  runs(justifier: MutantSite, candidate: MutantSite): boolean
}

/**
 * Mutant named by its mutator and the node it replaces.
 */
export interface MutantSite {
  /**
   * Id of the mutator.
   */
  mutator: string

  /**
   * Node the mutant replaces. The plans name only mutants without a focus, or
   * whose focus starts at that node or lies in its token, so the node places
   * them as ignore directives do (see `getMutantSite`).
   */
  node: Node
}

/**
 * Context with the test of each mutator context, created once.
 */
let runContexts = new WeakMap<MutatorContext, RunContext>()

/**
 * Adds the test of the redundancy rules to a mutator context (catalog 2.7): a
 * justifying mutant counts when it will run, or when its mutator is enabled and
 * the candidate itself is ignored, so that an ignore comment never adds or
 * removes an ignored entry. A justifying mutant that only changes a log message
 * never counts, since it is skipped (see `isLogMessage`). A mutator context
 * always gets the same context back, so that what the rules remember for it
 * (see `getLiteralFlip`) serves every node of the file.
 *
 * @param context - Mutator context of the file.
 * @returns The context with the test of mutants that will run.
 */
export function createRunContext(context: MutatorContext): RunContext {
  let runContext = runContexts.get(context)
  if (!runContext) {
    runContext = {
      ...context,
      runs(justifier: MutantSite, candidate: MutantSite): boolean {
        return (
          !context.syntax.isLogMessage(justifier.node) &&
          (context.isActive(justifier.mutator, justifier.node) ||
            (context.isEnabled(justifier.mutator) &&
              !context.isActive(candidate.mutator, candidate.node)))
        )
      },
    }
    runContexts.set(context, runContext)
  }
  return runContext
}
