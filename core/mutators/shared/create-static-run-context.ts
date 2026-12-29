import type { MutatorContext } from '../../../types/mutator/mutator-context'
import type { RunContext } from './create-run-context'

/**
 * Context with the test of each mutator context, created once.
 */
let staticContexts = new WeakMap<MutatorContext, RunContext>()

/**
 * Adds a test to a mutator context under which every mutant counts as running
 * (catalog 5.2, O19): an ownership skip is judged with every mutator enabled
 * and without ignore comments, so it never depends on the preset or on
 * comments. A mutator context always gets the same context back, and that
 * context itself, so that what the rules remember for it (see `getLiteralFlip`)
 * serves every nested decision.
 *
 * @param context - Mutator context of the file.
 * @returns The context with a test that always holds.
 */
export function createStaticRunContext(context: MutatorContext): RunContext {
  let staticContext = staticContexts.get(context)
  if (!staticContext) {
    staticContext = {
      ...context,
      runs(): boolean {
        return true
      },
    }
    staticContexts.set(context, staticContext)
    staticContexts.set(staticContext, staticContext)
  }
  return staticContext
}
