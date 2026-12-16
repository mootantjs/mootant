import type { RunResult } from '../run/run-result'

/**
 * How a run of the run command ended, for the page of `mootant run --ui`.
 */
export type RunOutcome =
  | {
      /**
       * Verdicts, files and timings of the run, which the page takes into the
       * result of its session.
       */
      result: RunResult

      /**
       * Kind of the outcome: the run ended and its report was printed.
       */
      kind: 'done'
    }
  | {
      /**
       * Why the run failed, as the terminal prints it after `Error:`.
       */
      message: string

      /**
       * Kind of the outcome: the run threw.
       */
      kind: 'failed'
    }
  | {
      /**
       * Kind of the outcome: Stop on the page or a signal interrupted the run.
       */
      kind: 'stopped'
    }
