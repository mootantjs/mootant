import type {
  IsolatedResult,
  IsolatedFacts,
} from '../../types/adapter/isolated-result'
import type { AdapterSession } from '../../types/adapter/adapter-session'
import type { AdapterContext } from '../../types/adapter/adapter-context'
import type { DryRunRequest } from '../../types/adapter/dry-run-request'
import type { DryRunResult } from '../../types/adapter/dry-run-result'
import type { IsolatedPlan } from '../../types/adapter/isolated-plan'
import type { CacheInputs } from '../../types/adapter/cache-inputs'
import type { BatchResult } from '../../types/adapter/batch-result'
import type { TestAdapter } from '../../types/adapter/test-adapter'
import type { Diagnostic } from '../../types/mutant/diagnostic'
import type { BatchPlan } from '../../types/adapter/batch-plan'

/**
 * What the sessions of a recorded adapter were given and gave.
 */
interface AdapterRecord {
  /**
   * Plans and results of the isolated runs, in call order, with the facts that
   * came while each run went on, as they were then.
   */
  isolated: {
    finished: IsolatedFacts[]
    result: IsolatedResult
    plan: IsolatedPlan
  }[]

  /**
   * Plans and results of the batch runs, in call order, with the facts that
   * came while each run went on, as they were then.
   */
  batches: {
    finished: BatchResult[]
    result: BatchResult
    plan: BatchPlan
  }[]

  /**
   * Requests and results of the dry runs, in call order.
   */
  dryRuns: { request: DryRunRequest; result: DryRunResult }[]

  /**
   * Context the last session started with, or null before a session started.
   */
  context: AdapterContext | null

  /**
   * What `listTestFiles` gave last, or null before it was called.
   */
  listed: string[] | null
}

/**
 * Wraps an adapter so that its sessions record, through the public contract
 * only, what the core gave them and what they gave back. Everything else passes
 * through unchanged: as `guardSession` does, the wrappers read the facts of the
 * adapter and its sessions from them each time and call their methods on them,
 * so that one that is an instance of a class, with getters and methods of its
 * class, works the same through them.
 *
 * @param adapter - Adapter to record.
 * @param onIsolated - Called right before each isolated run, with its plan.
 * @returns The recording adapter and its record.
 */
export function recordAdapter(
  adapter: TestAdapter,
  onIsolated?: (plan: IsolatedPlan) => Promise<void> | void,
): { record: AdapterRecord; adapter: TestAdapter } {
  let record: AdapterRecord = {
    context: null,
    isolated: [],
    listed: null,
    batches: [],
    dryRuns: [],
  }
  return {
    adapter: {
      start: async (context): Promise<AdapterSession> => {
        record.context = context
        let session = await adapter.start(context)
        return {
          get runBatch(): AdapterSession['runBatch'] {
            return session.runBatch === undefined ?
                undefined
              : async (plan, onUnitFacts) => {
                  let finished: BatchResult[] = []
                  let result = await session.runBatch!(plan, facts => {
                    finished.push(structuredClone(facts))
                    onUnitFacts?.(facts)
                  })
                  record.batches.push({ finished, result, plan })
                  return result
                }
          },
          runIsolated: async (plan, onUnitFacts) => {
            await onIsolated?.(plan)
            let finished: IsolatedFacts[] = []
            let result = await session.runIsolated(plan, facts => {
              finished.push(structuredClone(facts))
              onUnitFacts?.(facts)
            })
            record.isolated.push({ finished, result, plan })
            return result
          },
          get cacheInputs(): (() => Promise<CacheInputs>) | undefined {
            return session.cacheInputs === undefined ?
                undefined
              : () => session.cacheInputs!()
          },
          dryRun: async request => {
            let result = await session.dryRun(request)
            record.dryRuns.push({ request, result })
            return result
          },
          listTestFiles: async () => {
            record.listed = await session.listTestFiles()
            return record.listed
          },
          get diagnostics(): readonly Diagnostic[] | undefined {
            return session.diagnostics
          },
          get version(): undefined | string {
            return session.version
          },
          get workers(): undefined | number {
            return session.workers
          },
          close: () => session.close(),
        }
      },
      get getSessionSettings(): (() => unknown) | undefined {
        return adapter.getSessionSettings === undefined ?
            undefined
          : () => adapter.getSessionSettings!()
      },
      get parallelUnits(): undefined | boolean {
        return adapter.parallelUnits
      },
      get version(): undefined | string {
        return adapter.version
      },
      get batch(): boolean {
        return adapter.batch
      },
      get name(): string {
        return adapter.name
      },
    } as TestAdapter,
    record,
  }
}
