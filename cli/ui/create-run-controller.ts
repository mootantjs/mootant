import type { LiveRunEvent } from '../../types/html/live-run-event'
import type { RunOutcome } from '../../types/cli/run-outcome'
import type { LiveState } from '../../types/html/live-state'
import type { EventHub, HubEvent } from './create-event-hub'
import type { RunEvent } from '../../types/run/run-event'
import type { LiveRun } from '../../types/cli/live-run'

/**
 * Kinds of events that start a phase of a run: the units and phases before one
 * no longer show.
 */
const PHASES = new Set<RunEvent['kind']>([
  'typecheck-start',
  'dry-start',
  'run-start',
  'dry-end',
])

/**
 * Kinds of events whose last one alone shows: notes and the reasons of repeated
 * dry runs.
 */
const NOTES = new Set<RunEvent['kind']>(['dry-again', 'note'])

/**
 * Run that goes.
 */
interface CurrentRun {
  /**
   * Controller that Stop aborts.
   */
  controller: AbortController

  /**
   * Last counts of the run, with its place, or null before the first.
   */
  verdicts: KeptEvent | null

  /**
   * Last note of the run, with its place, or null before the first.
   */
  note: KeptEvent | null

  /**
   * Events of the run a page that connects now needs besides the last counts
   * and note, each with its place among all events of the run: earlier phases
   * and their units are left out.
   */
  events: KeptEvent[]

  /**
   * Settles when the run ended and the pages got its outcome.
   */
  done: Promise<void>

  /**
   * Whether Stop asked the run to end.
   */
  stopping: boolean

  /**
   * Command line of the run.
   */
  command: string

  /**
   * When the run started, in milliseconds of `performance.now()`.
   */
  started: number

  /**
   * Number of the run, from 1.
   */
  number: number

  /**
   * Number of events the run passed on so far.
   */
  count: number
}

/**
 * Runs of `mootant run --ui`, one at a time.
 */
interface RunController {
  /**
   * Starts a run unless one goes.
   *
   * @param command - Command line of the run, for the pages.
   * @param task - Run, which gets its controller and the listener of its
   *   events.
   * @returns False when a run goes.
   */
  start(command: string, task: (live: LiveRun) => Promise<RunOutcome>): boolean

  /**
   * Resolves once no run goes.
   */
  settled(): Promise<void>

  /**
   * Events a page gets first when it connects: the state, then the events of
   * the run that goes.
   *
   * @returns The events.
   */
  first(): HubEvent[]

  /**
   * Number of the report the pages show: 0 before the first run that ends with
   * a result, then one more for each.
   *
   * @returns The number.
   */
  report(): number

  /**
   * Asks the run that goes to end.
   *
   * @returns False when no run goes.
   */
  stop(): boolean
}

/**
 * Event a run keeps for pages that connect later.
 */
interface KeptEvent {
  /**
   * The event as the pages got it.
   */
  entry: LiveRunEvent

  /**
   * Place of the event among all events of the run.
   */
  place: number
}

/**
 * Creates the controller of the runs of `mootant run --ui`: one run at a time,
 * each with an `AbortController` of its own, which Stop aborts. The pages get
 * the state whenever it changes and the events of the run that goes, each with
 * its time from the start of the run; what the tests write never reaches them.
 * Events that come after their run ended are dropped. A page that connects
 * during a run gets the events it needs to show the progress as the others do.
 * A run that ends with a result gives the pages the next report number, after
 * the task has taken the result into what the pages show.
 *
 * @param hub - Pages that follow the server.
 * @returns Functions that start and stop runs and tell their state and report.
 */
export function createRunController(hub: EventHub): RunController {
  let current: CurrentRun | null = null
  let last: { outcome: LiveState['outcome']; message: string | null } = {
    message: null,
    outcome: null,
  }
  let reports = 0
  let runs = 0
  let command: string | null = null
  /**
   * Describes the state for the pages.
   *
   * @returns The state.
   */
  function describe(): LiveState {
    let status: LiveState['status'] = 'idle'
    if (current) {
      status = current.stopping ? 'stopping' : 'running'
    }
    return {
      elapsed: current ? Math.round(performance.now() - current.started) : null,
      message: last.message,
      outcome: last.outcome,
      report: reports,
      run: runs,
      command,
      status,
    }
  }
  /**
   * Sends the state to every page.
   */
  function announce(): void {
    hub.send({ data: describe(), name: 'state' })
  }
  /**
   * Passes an event of a run on to the pages while the run goes, and keeps it
   * for pages that connect later.
   *
   * @param run - Run of the event.
   * @param event - Event of the run.
   */
  function pass(run: CurrentRun, event: RunEvent): void {
    if (current !== run || event.kind === 'output') {
      return
    }
    let entry: LiveRunEvent = {
      time: Math.round(performance.now() - run.started),
      run: run.number,
      event,
    }
    let { kind } = event
    let kept = { place: run.count, entry }
    run.count += 1
    if (kind === 'verdicts') {
      run.verdicts = kept
    } else if (NOTES.has(kind)) {
      run.note = kept
    } else {
      if (PHASES.has(kind)) {
        run.events = run.events.filter(
          ({ entry: { event: old } }) =>
            !PHASES.has(old.kind) && old.kind !== 'unit-end',
        )
      }
      run.events.push(kept)
    }
    hub.send({ data: entry, name: 'run' })
  }
  return {
    start(nextCommand, task) {
      if (current) {
        return false
      }
      runs += 1
      command = nextCommand
      let run: CurrentRun = {
        controller: new AbortController(),
        started: performance.now(),
        done: Promise.resolve(),
        command: nextCommand,
        stopping: false,
        verdicts: null,
        number: runs,
        events: [],
        note: null,
        count: 0,
      }
      /**
       * Runs the task and keeps how it ended.
       */
      async function execute(): Promise<void> {
        let outcome: RunOutcome
        try {
          outcome = await task({
            onProgress: event => {
              pass(run, event)
            },
            controller: run.controller,
          })
        } catch (error) {
          outcome = { message: (error as Error).message, kind: 'failed' }
        }
        current = null
        last = {
          message: outcome.kind === 'failed' ? outcome.message : null,
          outcome: outcome.kind,
        }
        if (outcome.kind === 'done') {
          reports += 1
          hub.send({ data: { report: reports }, name: 'report' })
        }
        announce()
      }
      current = run
      announce()
      run.done = execute()
      return true
    },
    first() {
      return [
        { data: describe(), name: 'state' },
        ...(current ?
          [...current.events, current.note, current.verdicts]
            .filter(kept => kept !== null)
            .toSorted((left, right) => left.place - right.place)
            .map(({ entry }) => ({ name: 'run', data: entry }))
        : []),
      ]
    },
    stop() {
      if (!current) {
        return false
      }
      if (!current.stopping) {
        current.stopping = true
        current.controller.abort()
        announce()
      }
      return true
    },
    async settled() {
      await current?.done
    },
    report: () => reports,
  }
}
