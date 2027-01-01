import type { AdapterContext } from '../../../types/adapter/adapter-context'
import type { BatchSession } from '../../../types/adapter/adapter-session'
import type { SwitchedFile } from '../../../types/adapter/switched-file'
import type { VitestAdapterOptions } from './vitest-adapter-options'
import type { UnitEnd } from '../../../types/adapter/unit-end'

/**
 * Start of the session, the first request of a host.
 */
export interface HostStart {
  /**
   * The context of the session but its callbacks and its signal, which cannot
   * cross.
   */
  context: Pick<
    AdapterContext,
    'parallelUnits' | 'workDirectory' | 'concurrency' | 'files' | 'root'
  >

  /**
   * Which callbacks the context of the session has.
   */
  callbacks: { onUnitEnd: boolean; onOutput: boolean }

  /**
   * Options of the adapter.
   */
  options: VitestAdapterOptions

  /**
   * Kind of the request.
   */
  kind: 'start'

  /**
   * Number of the request, which its answer repeats.
   */
  id: number
}

/**
 * Call of a method of the session.
 */
export interface HostCall {
  /**
   * The switched files, when the list changed since the last request with one.
   */
  files?: readonly SwitchedFile[]

  /**
   * Whether the call of `runIsolated` or `runBatch` has an `onUnitFacts`.
   */
  unitFacts?: boolean

  /**
   * Method to call.
   */
  method: HostMethod

  /**
   * Argument of the method, if it takes one.
   */
  value?: unknown

  /**
   * Kind of the request.
   */
  kind: 'call'

  /**
   * Number of the request, which its answer repeats.
   */
  id: number
}

/**
 * Final facts of a unit of a running isolated or batch run, for its
 * `onUnitFacts`.
 */
export interface HostUnitFacts {
  /**
   * The facts, as a result that tells of this unit alone, with the list of
   * files written (`createListWriter`).
   */
  facts: ReadLists<WrittenList>

  /**
   * Kind of the message.
   */
  kind: 'unit-facts'

  /**
   * New paths of the written list.
   */
  paths: string[]

  /**
   * Number of the request of the run.
   */
  id: number
}

/**
 * Answer to a request.
 */
export interface HostAnswer {
  /**
   * New paths of the lists of files in the value, which are written
   * (`createListWriter`); only the answer to a run has them.
   */
  paths?: string[]

  /**
   * Kind of the message.
   */
  kind: 'answer'

  /**
   * What the method gave.
   */
  value: unknown

  /**
   * Number of the request.
   */
  id: number
}

/**
 * The parts of `DryRunResult`, `IsolatedResult` and `BatchResult` that hold
 * lists of the files that a test file or a unit depended on.
 */
export interface ReadLists<List> {
  /**
   * Units of an isolated run.
   */
  units?: { inputs?: { dependencies?: List | null } | null }[]

  /**
   * Inputs of the units of a batch.
   */
  inputs?: { dependencies?: List | null }[]

  /**
   * Test files of a dry run.
   */
  files?: { dependencies?: List | null }[]
}

/**
 * What a host sends mootant's process: the answer to a request or why it
 * failed, and the calls of the callbacks of the context. All of it crosses as
 * JSON.
 */
export type HostMessage =
  | { stack: undefined | string; message: string; kind: 'failure'; id: number }
  | { file: string | null; kind: 'output'; text: string }
  | { kind: 'unit-end'; end?: UnitEnd }
  | HostUnitFacts
  | HostAnswer

/**
 * Methods of a session that mootant's process calls in the process of the
 * session.
 */
export type HostMethod =
  | 'listTestFiles'
  | 'cacheInputs'
  | 'runIsolated'
  | 'runBatch'
  | 'dryRun'
  | 'close'

/**
 * Facts of a started session, the answer to `HostStart`.
 */
export type HostSession = Pick<
  BatchSession,
  'diagnostics' | 'version' | 'workers'
>

/**
 * What mootant's process sends the process of a Vitest session (the host).
 * `interrupt` stops the workers of the session (`AdapterContext.signal`).
 */
export type HostRequest = { kind: 'interrupt' } | HostStart | HostCall

/**
 * List of files as it crosses (`createListWriter`): the number of a list that
 * crossed before, else the numbers of its paths.
 */
export type WrittenList = number[] | number
