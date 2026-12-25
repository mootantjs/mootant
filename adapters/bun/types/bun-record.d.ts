import type { UnitEndRecord } from '../../shared/types/unit-end-record'
import type { LateRecord } from '../../shared/types/late-record'

/**
 * One line of the out file of a test process of Bun. The preload writes each
 * record when it happens, synchronously, so a process that is stopped keeps
 * what it wrote so far; only the `load` records of the last modules may be
 * missing then, as they wait for the next record of another kind.
 */
export type BunRecord =
  | {
      /**
       * Ids of the sites evaluated in all attempts of the test, sorted, or null
       * when coverage is not collected (isolated units).
       */
      covers: string[] | null

      /**
       * First line of the failure of the last attempt, at most 200 code units,
       * or null.
       */
      message: string | null

      /**
       * Whether the test ran beside another one of its name.
       */
      overlapped: boolean

      /**
       * Earlier tests of the process with the same name, counted as they open.
       */
      occurrence: number

      /**
       * Whether the test failed by a time limit of `node:test`, which the
       * report of the tests does not tell.
       */
      timedOut: boolean

      /**
       * Whether the active mutant's site had returned true when the test
       * failed, or when the attempt ended for a test that did not fail.
       */
      reached: boolean

      /**
       * Whether the test skipped itself.
       */
      skipped: boolean

      /**
       * Whether the attempt ended failed, which the report may turn around, as
       * for `test.failing`.
       */
      failed: boolean

      /**
       * Site evaluations of the process during all attempts of the test.
       */
      hits: number

      /**
       * Full name of the test, with its suites, joined by `>`.
       */
      name: string

      /**
       * Kind of the record: an attempt of a test ended. The last one of a test
       * counts.
       */
      kind: 'try'

      /**
       * Position of the test in the order in which the tests of the process
       * opened.
       */
      seq: number
    }
  | {
      /**
       * Earlier tests of the process with the same name, counted as they open.
       */
      occurrence: number

      /**
       * Limit of the test in milliseconds, or 0 for one that Bun never stops.
       */
      timeout: number

      /**
       * Kind of the record: an attempt of a test begins, in a dry run.
       */
      kind: 'open'

      /**
       * Full name of the test, with its suites, joined by `>`.
       */
      name: string

      /**
       * Position of the test in the order in which the tests of the process
       * opened.
       */
      seq: number
    }
  | {
      /**
       * Kind of the record. `load`: Bun asked for a module. `served`: the
       * switched text of a file ran. `mismatched`: the text of a switched file
       * on the disk is not the one mootant listed mutants from.
       */
      kind: 'mismatched' | 'served' | 'load'

      /**
       * Absolute path of the file, or the id of a module that is none. A `load`
       * record has the query of the import too, but for a file whose switched
       * text was to load.
       */
      file: string
    }
  | {
      /**
       * Exit code that the code had set by then, or null when it set none.
       */
      exitCode: number | string | null

      /**
       * Kind of the record: the active mutant's site returned true for the
       * first time.
       */
      kind: 'reached'

      /**
       * Site evaluations of the process so far.
       */
      hits: number
    }
  | {
      /**
       * Switched files that Bun had loaded before mootant's preload.
       */
      early: string[]

      /**
       * Kind of the record: mootant's preload is ready, before any module of
       * the project loads.
       */
      kind: 'start'

      /**
       * Epoch milliseconds when the process had its unit.
       */
      time: number
    }
  | {
      /**
       * Kind of the record: a process or worker that a test started, where
       * mootant switches nothing, loaded a switched file. That process writes
       * it.
       */
      kind: 'child'

      /**
       * Absolute path of the switched file.
       */
      file: string
    }
  | {
      /**
       * Kind of the record: the next evaluation of a site passes the hit limit
       * and throws.
       */
      kind: 'crossed'

      /**
       * Site evaluations of the process with that one.
       */
      hits: number
    }
  | {
      /**
       * Kind of the record: this test failed after the mutant was reached, and
       * the tests that open later are skipped.
       */
      kind: 'bail'

      /**
       * Position of the test.
       */
      seq: number
    }
  | {
      /**
       * Kind of the record: the code called something of Bun that reads files
       * which mootant cannot name, such as a native library. Written once.
       */
      kind: 'unknown'
    }
  | {
      /**
       * Kind of the record: the process exits, as far as Bun tells it.
       */
      kind: 'exit'

      /**
       * Site evaluations of the process.
       */
      hits: number
    }
  | BunEndRecord
  | LateRecord

/**
 * Record of the end of a test file, written once. Its `required` lists the
 * modules of Bun's cache that no `load` record has, as an addon, but for those
 * that the code wrote itself.
 */
interface BunEndRecord extends UnitEndRecord {
  /**
   * Ids of the sites evaluated outside tests, sorted, or null when coverage is
   * not collected (isolated units).
   */
  covers: string[] | null

  /**
   * Epoch milliseconds when the first test opened, in a dry run with a test.
   */
  opened: number | null

  /**
   * Whether two tests overlapped.
   */
  concurrent: boolean

  /**
   * Whether a test of `node:test` ran and none told of a failure, in a dry run.
   */
  nodeTest: boolean

  /**
   * Files the unit switches that ran past mootant (`BunSwitch.listPast`).
   */
  past: string[]

  /**
   * Epoch milliseconds of the end.
   */
  ended: number

  /**
   * Site evaluations of the process.
   */
  total: number

  /**
   * Site evaluations outside tests in a dry run, else 0.
   */
  hits: number
}
