import type { LiveRunEvent } from '../../../types/html/live-run-event'
import type { LiveProgress } from '../../../types/html/live-progress'
import type { HtmlReport } from '../../../types/report/html-report'
import type { LiveToast } from '../../../types/html/live-toast'
import type { LiveState } from '../../../types/html/live-state'
import type { LiveData } from '../../../types/html/live-data'

import { decorateMutantPanel } from './decorate-mutant-panel'
import { describeLiveOutcome } from './describe-live-outcome'
import { renderLiveProgress } from './render-live-progress'
import { describeLiveState } from './describe-live-state'
import { paintLiveButtons } from './paint-live-buttons'
import { renderLiveToast } from './render-live-toast'
import { applyRunEvent } from './apply-run-event'
import { connectEvents } from './connect-events'
import { createElement } from './create-element'
import { decorateTree } from './decorate-tree'
import { getLiveIcon } from './get-live-icon'
import { getRunBody } from './get-run-body'
import { escapeHtml } from './escape-html'
import { setMarkup } from './set-markup'
import { postLive } from './post-live'

/**
 * Milliseconds between the updates of the times of a run that goes.
 */
const TICK = 1000

/**
 * Status line of a page that lost the server.
 */
const LOST = 'Not connected to mootant: the command may have ended.'

/**
 * Milliseconds a run may take to stop before the status line tells how to end
 * Mootant.
 */
const STOP_LIMIT = 5000

/**
 * Milliseconds a notification that is not an error stays.
 */
const TOAST_TIME = 6000

/**
 * Key of the session storage that keeps the notification of a run whose report
 * loads the page again.
 */
const TOAST_KEY = 'mootant-live-toast'

/**
 * Starts the live layer of the page of `mootant run --ui` over the report of
 * the session (`startReport`). Run and Stop go to the header, next to search;
 * below the header a line tells the state of the server and the progress of the
 * run that goes as the terminal shows it, with its last note, and a bar on the
 * top edge of the header runs until the units of a phase are known, then fills
 * as they end. Each folder and file of the file list gets a Run button, and the
 * panel of a mutant a Re-check button; Run on a file also opens it. While a run
 * goes, Run of the header shows a loader, and so do the buttons of what this
 * page asked to run, a folder with each folder and file inside; a run that
 * takes a few seconds to stop gets a hint to end Mootant. How each run since
 * the page loaded ended, and why the server refused a request, come as
 * notifications in a corner: an error stays until closed, the rest for a few
 * seconds, and the one of a run whose report loads the page again comes after
 * the load. The footer tells that the page is live. The page follows the events
 * of the server while it is visible, and loads again when the server has
 * another report than the one it shows, so the location stays. The buttons that
 * start runs do nothing while the page has no connection or a run goes.
 *
 * @param document - Page with the report that `startReport` started.
 * @param data - Token, number of the report and command line of the session.
 */
export function startLive(document: Document, data: LiveData): void {
  let window = document.defaultView!
  let ids = (
    JSON.parse(
      document.querySelector('#report-data')!.textContent,
    ) as HtmlReport
  ).mutants.map(mutant => mutant.id)
  let header = document.querySelector('.header')!
  let runButton = createElement(
    document,
    `<button class="icon-button" type="button" data-live-run aria-label="Run" title="Run ${escapeHtml(data.command)}" aria-disabled="true">${getLiveIcon('player-play')}</button>`,
  )
  let stopButton = createElement(
    document,
    `<button class="icon-button" type="button" data-live-stop aria-label="Stop" title="Stop the run" aria-disabled="true">${getLiveIcon('player-stop')}</button>`,
  )
  header.querySelector('.tools')!.prepend(runButton, stopButton)
  let meter = createElement(
    document,
    '<span class="live-meter" aria-hidden="true" hidden></span>',
  )
  header.append(meter)
  let status = createElement(
    document,
    '<p class="live-status" role="status"></p>',
  )
  let line = createElement(document, '<p class="live-progress"></p>')
  let note = createElement(document, '<p class="live-note"></p>')
  let section = createElement(
    document,
    '<section class="live container" aria-label="Run"></section>',
  )
  section.append(status, line, note)
  header.after(section)
  let toasts = createElement(
    document,
    '<section class="live-toasts" aria-label="Notifications" aria-live="polite"></section>',
  )
  document.body.append(toasts)
  let footer = document.querySelector('.footer-inner > span')!
  footer.textContent = footer.textContent.replace(
    'one file, opens offline',
    'live while mootant runs',
  )
  let state: LiveState | null = null
  let connected = false
  let progress = createProgress(0)
  let offset = 0
  let frame = 0
  let stop: (() => void) | null = null
  let fresh = true
  let asked: ReturnType<typeof getRunBody> | null = null
  let stopping: number | null = null

  /**
   * Creates the progress of a run before its first event.
   *
   * @param started - When the run started, in milliseconds of
   *   `performance.now()`.
   * @returns Progress with no phase, units or counts yet.
   */
  function createProgress(started: number): LiveProgress {
    return {
      label: 'preparing',
      estimator: null,
      verdicts: null,
      total: null,
      note: null,
      done: 0,
      started,
    }
  }

  /**
   * Tells whether a run goes.
   *
   * @returns Whether the server runs or stops a run.
   */
  function isRunning(): boolean {
    return state !== null && state.status !== 'idle'
  }

  /**
   * Sets the buttons that start runs for the state.
   */
  function paint(): void {
    let running = isRunning()
    paintLiveButtons(document, {
      inert: !connected || running || asked !== null,
      running,
      asked,
    })
  }

  /**
   * Shows the buttons, the progress, the note and the bar for the state.
   */
  function update(): void {
    frame = 0
    let running = isRunning()
    paint()
    if (connected && state) {
      announce(
        describeLiveState(
          state,
          stopping !== null && performance.now() - stopping >= STOP_LIMIT,
        ),
      )
    }
    stopButton.setAttribute('aria-disabled', String(!connected || !running))
    let total = running ? (progress.total ?? 0) : 0
    meter.hidden = !running
    meter.toggleAttribute('data-indeterminate', total === 0)
    meter.style.setProperty(
      '--live-done',
      String(total ? progress.done / total : 0),
    )
    setMarkup(
      line,
      running ? renderLiveProgress(progress, performance.now()) : '',
    )
    note.textContent = running ? (progress.note ?? '') : ''
  }

  /**
   * Updates the page at the next frame, once.
   */
  function schedule(): void {
    if (frame === 0) {
      frame = window.requestAnimationFrame(update)
    }
  }

  /**
   * Sets the status line, only when it changes, so assistive technology reads
   * it once.
   *
   * @param text - Text of the status line.
   */
  function announce(text: string): void {
    if (status.textContent !== text) {
      status.textContent = text
    }
  }

  /**
   * Adds the buttons of the runs to the file list and the mutant panel where
   * they are missing, and sets them for the state.
   */
  function decorate(): void {
    decorateTree(document, true)
    decorateMutantPanel(document, ids, true)
    paint()
  }

  /**
   * Shows a notification, for a few seconds unless it is an error.
   *
   * @param toast - Notification.
   */
  function notify(toast: LiveToast): void {
    let element = createElement(document, renderLiveToast(toast))
    toasts.append(element)
    if (toast.kind !== 'error') {
      window.setTimeout(() => {
        element.remove()
      }, TOAST_TIME)
    }
  }

  /**
   * Loads the page again for another report, with the notification to show
   * after the load.
   *
   * @param toast - Notification of the run whose report came, or null.
   */
  function reload(toast: LiveToast | null): void {
    if (toast) {
      try {
        window.sessionStorage.setItem(TOAST_KEY, JSON.stringify(toast))
      } catch {
        /* The page loads without the notification. */
      }
    }
    window.location.reload()
  }

  /**
   * Starts following the events of the server.
   */
  function connect(): void {
    fresh = true
    stop = connectEvents(window, {
      state(next) {
        if (next.report !== data.report) {
          reload(describeLiveOutcome(next))
          return
        }
        if (fresh || next.run !== state?.run) {
          offset = performance.now() - (next.elapsed ?? 0)
          progress = createProgress(offset)
        }
        let ended =
          state !== null &&
          (next.run > state.run || (isRunning() && next.run === state.run))
        let toast = ended ? describeLiveOutcome(next) : null
        if (toast) {
          notify(toast)
        }
        if (next.status === 'idle') {
          asked = null
        }
        if (next.status !== 'stopping') {
          stopping = null
        } else if (stopping === null || next.run !== state?.run) {
          stopping = performance.now()
        }
        fresh = false
        state = next
        connected = true
        update()
      },
      report({ report }) {
        if (report !== data.report) {
          reload(
            state === null ? null : (
              describeLiveOutcome({ ...state, outcome: 'done', status: 'idle' })
            ),
          )
        }
      },
      run(entry: LiveRunEvent) {
        if (state?.status !== 'idle' && entry.run === state?.run) {
          applyRunEvent(progress, entry.event, offset + entry.time)
          schedule()
        }
      },
      lost() {
        connected = false
        fresh = true
        announce(LOST)
        update()
      },
    })
  }

  /**
   * Sends what a button asks and tells why the server refused it.
   *
   * @param path - Route of the request.
   * @param body - What the request asks for.
   */
  async function send(path: '/stop' | '/run', body: object): Promise<void> {
    let message = await postLive(window, { token: data.token, path, body })
    if (message !== null) {
      asked = null
      notify({ title: message, kind: 'error', text: null })
      update()
    }
  }

  toasts.addEventListener('click', event => {
    ;(event.target as Element)
      .closest('[data-live-close]')
      ?.closest('.live-toast')
      ?.remove()
  })

  document.addEventListener('click', event => {
    let button = (event.target as Element).closest<HTMLElement>(
      '[data-live-run], [data-live-stop], [data-live-path], [data-live-mutant]',
    )
    if (!button || button.getAttribute('aria-disabled') === 'true') {
      return
    }
    if ('liveStop' in button.dataset) {
      void send('/stop', {})
      return
    }
    let link = button.previousElementSibling
    if (link?.matches('.tree-file')) {
      window.location.hash = link.getAttribute('href')!
    }
    asked = getRunBody(button)
    update()
    void send('/run', asked)
  })

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      stop?.()
      stop = null
    } else if (!stop) {
      connect()
    }
  })

  try {
    let kept = window.sessionStorage.getItem(TOAST_KEY)
    window.sessionStorage.removeItem(TOAST_KEY)
    if (kept !== null) {
      notify(JSON.parse(kept) as LiveToast)
    }
  } catch {
    /* The page shows no notification of the last run. */
  }
  decorate()
  let observer = new window.MutationObserver(decorate)
  observer.observe(document.querySelector('#main')!, {
    childList: true,
    subtree: true,
  })
  window.setInterval(() => {
    if (isRunning()) {
      update()
    }
  }, TICK)
  if (document.visibilityState !== 'hidden') {
    connect()
  }
}
