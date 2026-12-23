import { expectTypeOf, describe, expect, it } from 'vitest'

import type {
  IsolatedAdapter,
  AdapterSession,
  IsolatedFacts,
  BatchAdapter,
  BatchSession,
  CacheInputs,
  MutatorMeta,
  TestAdapter,
  Diagnostic,
  RunInputs,
  Mutator,
} from '../../core/index'

import { resolveSwitchedText } from '../../core/instrument/resolve-switched-text'
import { defineConfig } from '../../core/config/define-config'
import { classifyTry } from '../../core/run/classify-try'
import * as entry from '../../core/index'

/**
 * Type of an adapter someone wrote.
 */
interface OwnAdapter<Batch, Session> {
  /**
   * Starts a session.
   */
  start(): Promise<Session>

  /**
   * Kebab-case name, such as `acme`.
   */
  name: string

  /**
   * Whether it has batch mode.
   */
  batch: Batch
}

describe('package entry', () => {
  it('exports defineConfig and the helpers of test runner adapters', () => {
    expect({ ...entry }).toStrictEqual({
      resolveSwitchedText,
      defineConfig,
      classifyTry,
    })
  })

  it('asks only the sessions of an adapter with batch mode for runBatch', () => {
    /**
     * Session that cannot run a batch plan.
     */
    type IsolatedSession = Omit<AdapterSession, 'runBatch'>

    expectTypeOf<IsolatedAdapter | BatchAdapter>().toEqualTypeOf<TestAdapter>()
    expectTypeOf<OwnAdapter<false, IsolatedSession>>().toExtend<TestAdapter>()
    expectTypeOf<OwnAdapter<false, BatchSession>>().toExtend<TestAdapter>()
    expectTypeOf<OwnAdapter<true, BatchSession>>().toExtend<TestAdapter>()
    expectTypeOf<
      OwnAdapter<true, IsolatedSession>
    >().not.toExtend<TestAdapter>()
    expectTypeOf<
      OwnAdapter<boolean, IsolatedSession>
    >().not.toExtend<TestAdapter>()
  })

  it('keeps batch of both kinds of adapters read-only', () => {
    expectTypeOf<Pick<IsolatedAdapter, 'batch'>>().toEqualTypeOf<{
      readonly batch: false
    }>()
    expectTypeOf<Pick<BatchAdapter, 'batch'>>().toEqualTypeOf<{
      readonly batch: true
    }>()
  })

  it('exports the types of what an adapter reports for the cache and as diagnostics', () => {
    expectTypeOf<
      AdapterSession['cacheInputs'] & {}
    >().returns.resolves.toEqualTypeOf<CacheInputs>()
    expectTypeOf<
      (AdapterSession['diagnostics'] & {})[number]
    >().toEqualTypeOf<Diagnostic>()
    expectTypeOf<IsolatedFacts['inputs'] & {}>().toEqualTypeOf<RunInputs>()
  })

  it('gives the check of options any values and takes a text or null', () => {
    /**
     * Check of the options of a mutator with one option.
     */
    type Check = MutatorMeta<{ round: boolean }>['validateOptions'] & {}

    expectTypeOf<Check>().toEqualTypeOf<
      (
        options: Readonly<Record<string, unknown> & { round?: unknown }>,
      ) => string | null
    >()
    expectTypeOf<(options: object) => null>().toExtend<Check>()
    expectTypeOf<(options: { round: boolean }) => null>().not.toExtend<Check>()
    expectTypeOf<(options: { round?: boolean }) => null>().not.toExtend<Check>()
  })

  it('lets generic code give a mutator the type of one with fewer options', () => {
    expectTypeOf(
      <Options extends { round: boolean }>(
        mutator: Mutator<Options>,
      ): Mutator<{ round: boolean }> => mutator,
    ).toBeFunction()
  })
})
