// @vitest-environment happy-dom
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'

import type { LiveRunEvent } from '../../../../types/html/live-run-event'
import type { LiveState } from '../../../../types/html/live-state'
import type { LiveData } from '../../../../types/html/live-data'
import type { RunEvent } from '../../../../types/run/run-event'

import { serializeReportData } from '../../../../cli/html/serialize-report-data'
import { startReport } from '../../../../cli/html/client/start-report'
import { createHtmlReport } from '../../../helpers/create-html-report'
import { startLive } from '../../../../cli/html/client/start-live'
import { setMarkup } from '../../../../cli/html/client/set-markup'
import { trackListeners } from '../../../helpers/track-listeners'

/**
 * Command line of the session, with quotes that the title of Run escapes.
 */
const COMMAND = 'mootant run "src" --ui'

/**
 * Status line of a page that lost the server.
 */
const LOST = 'Not connected to mootant: the command may have ended.'

/**
 * Removers of the listeners the started pages added to the shared document and
 * window, where they would answer the events of a later page too.
 */
let stops: (() => void)[] = []

/**
 * Event sources the pages opened, in order.
 */
let sources: FakeEventSource[] = []

/**
 * Stand-in for the `EventSource` of the browser, through which the tests send
 * the events of the server.
 */
class FakeEventSource extends EventTarget {
  /**
   * Stops the events.
   */
  public readonly close = vi.fn<() => void>()

  /**
   * Address the events come from.
   */
  public readonly url: string

  /**
   * Opens a source and adds it to `sources`.
   *
   * @param url - Address the events come from.
   */
  public constructor(url: string) {
    super()
    this.url = url
    sources.push(this)
  }
}

/**
 * Tells which buttons of the runs do nothing for now.
 *
 * @returns The `aria-disabled` value of each button of the runs, by the path or
 *   mutant it runs, or by `run` and `stop` for those of the header.
 */
function readInert(): Record<string, string | null> {
  return Object.fromEntries(
    [
      ...document.querySelectorAll<HTMLElement>(
        '[data-live-run], [data-live-stop], [data-live-path], [data-live-mutant]',
      ),
    ].map(button => [
      button.dataset['livePath'] ??
        button.dataset['liveMutant'] ??
        ('liveStop' in button.dataset ? 'stop' : 'run'),
      button.getAttribute('aria-disabled'),
    ]),
  )
}

/**
 * Starts the page of a session as its client does, over the report.
 *
 * @param report - Number of the report the page holds, 0 before the first run
 *   ends.
 */
function start(report: number): void {
  let data: LiveData = { command: COMMAND, token: 'secret', report }
  setMarkup(
    document.body,
    `<div id="app"></div><script type="application/json" id="report-data">${serializeReportData(createHtmlReport())}</script><script type="application/json" id="live-data">${serializeReportData(data)}</script>`,
  )
  startReport(document)
  startLive(document, data)
}

/**
 * Tells the icon of each button that starts a run.
 *
 * @returns Name of the icon of each button, by the path or mutant it runs, or
 *   by `run` for the one of the header.
 */
function readIcons(): Record<string, string> {
  return Object.fromEntries(
    [
      ...document.querySelectorAll<HTMLElement>(
        '[data-live-run], [data-live-path], [data-live-mutant]',
      ),
    ].map(button => [
      button.dataset['livePath'] ?? button.dataset['liveMutant'] ?? 'run',
      button.querySelector('.icon')!.getAttribute('class')!.slice(10),
    ]),
  )
}

/**
 * Describes the notifications the page shows, in order.
 *
 * @returns Kind, title and text of each notification.
 */
function readToasts(): string[] {
  return [...document.querySelectorAll<HTMLElement>('.live-toast')].map(
    toast =>
      `${toast.dataset['kind']}: ${toast.querySelector('.live-toast-title')!.textContent}${
        toast.querySelector('.live-toast-text') ?
          ` (${toast.querySelector('.live-toast-text')!.textContent})`
        : ''
      }`,
  )
}

/**
 * Sends the state of the server.
 *
 * @param fields - What differs from a server that runs `mootant run src` as its
 *   first run since its start, for a page without a report.
 */
function sendState(fields: Partial<LiveState> = {}): void {
  let state: LiveState = {
    command: 'mootant run src',
    status: 'running',
    outcome: null,
    message: null,
    elapsed: 0,
    report: 0,
    run: 1,
    ...fields,
  }
  emit('state', state)
}

/**
 * Element that matches a selector, which the test expects to exist.
 *
 * @param selector - CSS selector.
 * @returns First matching element.
 */
function get(selector: string): HTMLElement {
  let element = document.querySelector<HTMLElement>(selector)
  if (!element) {
    throw new Error(`No element matches ${selector}.`)
  }
  return element
}

/**
 * Builds the options the page passes to `fetch` for a request of a button.
 *
 * @param body - JSON text of the request.
 * @returns Options of the request, with the token of the session.
 */
function createRequest(body: string): RequestInit {
  return {
    headers: {
      'content-type': 'application/json',
      'x-mootant-token': 'secret',
    },
    method: 'POST',
    body,
  }
}

/**
 * Sends an event of the server through the source the page opened last.
 *
 * @param name - Name of the event.
 * @param data - Data of the event, sent as JSON.
 */
function emit(name: 'report' | 'state' | 'run', data: unknown): void {
  sources
    .at(-1)!
    .dispatchEvent(new MessageEvent(name, { data: JSON.stringify(data) }))
}

/**
 * Sends an event of a run.
 *
 * @param run - Number of the run.
 * @param time - Milliseconds from the start of the run to the event.
 * @param event - What the run reported.
 */
function sendRun(run: number, time: number, event: RunEvent): void {
  let entry: LiveRunEvent = { event, time, run }
  emit('run', entry)
}

/**
 * Clicks an element that the test expects to exist.
 *
 * @param selector - CSS selector of the element.
 */
function click(selector: string): void {
  get(selector).dispatchEvent(new MouseEvent('click', { bubbles: true }))
}

/**
 * Text of an element that the test expects to exist, with its white space
 * joined into single spaces.
 *
 * @param selector - CSS selector.
 * @returns Text of the first matching element.
 */
function text(selector: string): string {
  return get(selector).textContent.replaceAll(/\s+/gu, ' ').trim()
}

/**
 * Waits for what ends after the current task: a request of a button, or the
 * page that follows a change of the location hash.
 */
async function settle(): Promise<void> {
  await new Promise(resolve => {
    setTimeout(resolve, 0)
  })
}

/**
 * Sends the state of a server that waits after a run of the first report, which
 * leaves the buttons of the runs free.
 */
function idle(): void {
  sendState({ outcome: 'done', status: 'idle', elapsed: null, report: 1 })
}

/**
 * Opens a location of the report and lets the page show it.
 *
 * @param hash - Location hash without `#`.
 */
async function open(hash: string): Promise<void> {
  location.hash = hash
  await settle()
}

/**
 * Loses the connection to the server, as the browser tells it.
 */
function lose(): void {
  sources.at(-1)!.dispatchEvent(new Event('error'))
}

describe('startLive', () => {
  beforeEach(async () => {
    location.hash = ''
    await settle()
    sources = []
    vi.useFakeTimers({
      toFake: [
        'requestAnimationFrame',
        'setInterval',
        'clearInterval',
        'performance',
      ],
    })
    vi.stubGlobal('EventSource', FakeEventSource)
    vi.stubGlobal(
      'fetch',
      vi
        .fn<typeof fetch>()
        .mockResolvedValue(new Response(null, { status: 202 })),
    )
    vi.spyOn(location, 'reload').mockImplementation(() => {})
    sessionStorage.clear()
    vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(() => {})
    vi.spyOn(globalThis, 'scrollTo').mockImplementation(() => {})
    trackListeners(document, stops)
    trackListeners(globalThis, stops)
  })

  afterEach(() => {
    for (let remove of stops.splice(0)) {
      remove()
    }
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('puts Run and Stop first among the tools of the report, the meter into its header, the live section right below it and a live note into the footer', () => {
    start(1)
    let run = get('.tools > :first-child')

    expect(
      [...get('.tools').children].map(
        tool => tool.getAttribute('aria-label') ?? tool.textContent.trim(),
      ),
    ).toStrictEqual([
      'Run',
      'Stop',
      'Search',
      'Download the report as JSON',
      'Toggle theme',
    ])
    expect(run.dataset['liveRun']).toBe('')
    expect(run.className).toBe('icon-button')
    expect(run.title).toBe(`Run ${COMMAND}`)
    expect(run.querySelector('.icon-player-play')?.tagName).toBe('svg')
    let stop = get('.tools > :nth-child(2)')

    expect(stop.dataset['liveStop']).toBe('')
    expect(stop.className).toBe('icon-button')
    expect(stop.title).toBe('Stop the run')
    expect(stop.querySelector('.icon-player-stop')?.tagName).toBe('svg')
    expect(text('.footer-inner > span')).toMatch(/ · live while mootant runs$/u)
    let header = get('.header')
    let meter = get('.live-meter')

    expect(header.lastElementChild).toBe(meter)
    expect(meter.hidden).toBe(true)
    expect(meter.getAttribute('aria-hidden')).toBe('true')
    let section = get('section.live')

    expect(header.nextElementSibling).toBe(section)
    expect(section.getAttribute('aria-label')).toBe('Run')
    expect(
      [...section.children].map(child => [
        child.className,
        child.getAttribute('role'),
      ]),
    ).toStrictEqual([
      ['live-status', 'status'],
      ['live-progress', null],
      ['live-note', null],
    ])
    expect(section.nextElementSibling).toBe(get('#main'))
    let toasts = get('.live-toasts')

    expect(document.body.lastElementChild).toBe(toasts)
    expect(toasts.getAttribute('aria-live')).toBe('polite')
    expect(toasts.getAttribute('aria-label')).toBe('Notifications')
    expect(toasts.children).toHaveLength(0)
  })

  it('keeps the buttons that start runs inert until the first state, while a run goes and once the connection is lost', () => {
    location.hash = '#/mutant/survived0001'
    start(1)

    expect(readInert()).toStrictEqual({
      'src/cart.ts': 'true',
      survived0001: 'true',
      stop: 'true',
      run: 'true',
      src: 'true',
    })
    expect(text('.live-status')).toBe('')
    sendState({ outcome: 'done', status: 'idle', elapsed: null, report: 1 })

    expect(readInert()).toStrictEqual({
      'src/cart.ts': 'false',
      survived0001: 'false',
      stop: 'true',
      run: 'false',
      src: 'false',
    })
    sendState({ report: 1, run: 2 })

    expect(readInert()).toStrictEqual({
      'src/cart.ts': 'true',
      survived0001: 'true',
      stop: 'false',
      run: 'true',
      src: 'true',
    })
    lose()

    expect(readInert()).toStrictEqual({
      'src/cart.ts': 'true',
      survived0001: 'true',
      stop: 'true',
      run: 'true',
      src: 'true',
    })
    expect(text('.live-status')).toBe(LOST)
    sendState({ elapsed: 300, report: 1, run: 2 })

    expect(readInert()).toStrictEqual({
      'src/cart.ts': 'true',
      survived0001: 'true',
      stop: 'false',
      run: 'true',
      src: 'true',
    })
    expect(text('.live-status')).toBe('Running mootant run src')
    sendState({ outcome: 'done', status: 'idle', elapsed: null, report: 1 })

    expect(readInert()).toStrictEqual({
      'src/cart.ts': 'false',
      survived0001: 'false',
      stop: 'true',
      run: 'false',
      src: 'false',
    })
  })

  it.each([
    {
      status: 'Running mootant run src',
      name: 'a run that goes',
      state: {},
      report: 0,
    },
    {
      status: 'Stopping mootant run src',
      state: { status: 'stopping' },
      name: 'a run that stops',
      report: 0,
    },
    {
      state: { outcome: 'done', status: 'idle', elapsed: null },
      name: 'a run that ended with its report',
      status: '',
      report: 1,
    },
    {
      state: { outcome: 'stopped', status: 'idle', elapsed: null },
      name: 'a run that stopped',
      status: '',
      report: 1,
    },
    {
      status:
        'Nothing has run yet: run the command from the header, or a folder or a file from the list.',
      state: { status: 'idle', command: null, elapsed: null, run: 0 },
      name: 'no run yet',
      report: 0,
    },
  ] satisfies {
    state: Partial<LiveState>
    status: string
    report: number
    name: string
  }[])(
    'tells the state of the server in the status line after $name',
    ({ report, status, state }) => {
      start(report)
      sendState({ ...state, report })

      expect(text('.live-status')).toBe(status)
    },
  )

  it('leaves the status line alone while its text stays the same', () => {
    start(0)
    sendState()
    let shown = get('.live-status').firstChild
    sendState({ elapsed: 500 })

    expect(get('.live-status').firstChild).toBe(shown)
    sendState({ status: 'stopping', elapsed: 600 })

    expect(get('.live-status').firstChild).not.toBe(shown)
    expect(text('.live-status')).toBe('Stopping mootant run src')
    lose()
    let lost = get('.live-status').firstChild
    lose()

    expect(get('.live-status').firstChild).toBe(lost)
    expect(text('.live-status')).toBe(LOST)
  })

  it('notifies how each run since the first state ended, also one that went while the page was hidden: an error until closed, the rest for a few seconds', () => {
    vi.useRealTimers()
    vi.useFakeTimers({
      toFake: [
        'requestAnimationFrame',
        'setInterval',
        'clearInterval',
        'setTimeout',
        'clearTimeout',
        'performance',
      ],
    })
    start(0)
    sendState({
      message: 'No test file found.',
      outcome: 'failed',
      status: 'idle',
      elapsed: null,
    })

    expect(readToasts()).toStrictEqual([])
    sendState({ run: 2 })
    sendState({
      message: 'Cannot read mootant.config.ts.',
      outcome: 'failed',
      status: 'idle',
      elapsed: null,
      run: 2,
    })
    sendState({
      message: 'Cannot read mootant.config.ts.',
      outcome: 'failed',
      status: 'idle',
      elapsed: null,
      run: 2,
    })

    expect(readToasts()).toStrictEqual([
      'error: Failed: mootant run src (Cannot read mootant.config.ts.)',
    ])
    expect(text('.live-status')).toBe('')
    sendState({ command: 'mootant run src/a.ts', run: 3 })
    sendState({ command: 'mootant run src/a.ts', status: 'stopping', run: 3 })
    sendState({
      command: 'mootant run src/a.ts',
      outcome: 'stopped',
      status: 'idle',
      elapsed: null,
      run: 3,
    })

    expect(readToasts()).toStrictEqual([
      'error: Failed: mootant run src (Cannot read mootant.config.ts.)',
      'stopped: Stopped: mootant run src/a.ts',
    ])
    sendState({ run: 4 })
    lose()
    sendState({ outcome: 'done', status: 'idle', elapsed: null, run: 4 })

    expect(readToasts()).toHaveLength(3)
    vi.advanceTimersByTime(5999)

    expect(readToasts()).toHaveLength(3)
    vi.advanceTimersByTime(1)

    expect(readToasts()).toStrictEqual([
      'error: Failed: mootant run src (Cannot read mootant.config.ts.)',
    ])
    vi.advanceTimersByTime(60_000)
    click('.live-toast-title')

    expect(readToasts()).toHaveLength(1)
    click('.live-toast-close svg')

    expect(readToasts()).toStrictEqual([])
    sendState({
      message: 'Vitest crashed.',
      outcome: 'failed',
      status: 'idle',
      elapsed: null,
      run: 6,
    })

    expect(readToasts()).toStrictEqual([
      'error: Failed: mootant run src (Vitest crashed.)',
    ])
  })

  it('shows the events of the running run at the next animation frame, once for several events', () => {
    start(0)
    sendState()

    expect(text('.live-progress')).toBe('preparing · 0.0s')
    vi.advanceTimersByTime(500)
    sendRun(1, 100, { kind: 'mutants', ignored: 0, total: 12, files: 2 })
    sendRun(1, 200, { kind: 'dry-start', files: 2 })
    sendRun(1, 300, { kind: 'unit-end', duration: null, unit: null })
    sendRun(1, 400, { message: 'Some tests are not repeatable.', kind: 'note' })

    expect(text('.live-progress')).toBe('preparing · 0.0s')
    expect(text('.live-note')).toBe('')
    expect(vi.getTimerCount()).toBe(2)
    vi.advanceTimersToNextFrame()

    expect(text('.live-progress')).toBe('dry run · 1 test file · 0.3s')
    expect(text('.live-note')).toBe('Some tests are not repeatable.')
    expect(vi.getTimerCount()).toBe(1)
    sendState({ status: 'stopping', elapsed: 512 })
    sendRun(1, 520, { kind: 'unit-end', duration: null, unit: null })
    vi.advanceTimersToNextFrame()

    expect(text('.live-status')).toBe('Stopping mootant run src')
    expect(text('.live-progress')).toBe('dry run · 2 test files · 0.3s')
    sendState({ outcome: 'stopped', status: 'idle', elapsed: null })

    expect(text('.live-progress')).toBe('')
    expect(text('.live-note')).toBe('')
  })

  it('runs the meter until the phase has a total, then fills it with the share of ended units, runs it again while types are checked, and hides it between runs', () => {
    start(0)
    let meter = get('.live-meter')

    expect(meter.hidden).toBe(true)
    sendState()

    expect(meter.hidden).toBe(false)
    expect(meter.hasAttribute('data-indeterminate')).toBe(true)
    sendRun(1, 0, { kind: 'dry-start', files: 2 })
    sendRun(1, 0, { kind: 'unit-end', duration: null, unit: null })
    vi.advanceTimersToNextFrame()

    expect(meter.hidden).toBe(false)
    expect(meter.hasAttribute('data-indeterminate')).toBe(true)
    expect(meter.style.getPropertyValue('--live-done')).toBe('0')
    sendRun(1, 0, {
      costs: [10, 10, 10, 10],
      chains: [0, 0, 1, 1],
      kind: 'run-start',
      run: 'isolated',
      confirming: 0,
      survivors: 0,
      retrying: 0,
      workers: 2,
      mutants: 3,
      round: 1,
      units: 4,
    })
    sendRun(1, 0, {
      kind: 'verdicts',
      survived: 0,
      timeout: 0,
      killed: 1,
      error: 0,
    })
    sendRun(1, 0, { kind: 'unit-end', duration: 5, unit: 0 })
    vi.advanceTimersToNextFrame()

    expect(meter.hidden).toBe(false)
    expect(meter.hasAttribute('data-indeterminate')).toBe(false)
    expect(meter.style.getPropertyValue('--live-done')).toBe('0.25')
    expect(text('.live-progress')).toBe(
      'testing 3 mutants · 1/4 test runs · killed 1 · survived 0 · 0.0s',
    )
    sendRun(1, 0, { kind: 'typecheck-start', mutants: 2 })
    vi.advanceTimersToNextFrame()

    expect(meter.hasAttribute('data-indeterminate')).toBe(true)
    expect(text('.live-progress')).toBe('checking types of 2 survivors · 0.0s')
    sendState({ outcome: 'done', status: 'idle', elapsed: null })

    expect(meter.hidden).toBe(true)
    expect(meter.style.getPropertyValue('--live-done')).toBe('0')
  })

  it('ignores the events of a run before the first state, of another run and while the server is idle', () => {
    start(0)
    sendRun(1, 0, { kind: 'dry-start', files: 2 })

    expect(vi.getTimerCount()).toBe(1)
    sendState({ run: 2 })
    sendRun(1, 0, { kind: 'dry-start', files: 2 })

    expect(vi.getTimerCount()).toBe(1)
    vi.advanceTimersByTime(1000)

    expect(text('.live-progress')).toBe('preparing · 1.0s')
    sendState({ outcome: 'done', status: 'idle', elapsed: null, run: 2 })
    sendRun(2, 0, { kind: 'dry-start', files: 2 })

    expect(vi.getTimerCount()).toBe(1)
    expect(text('.live-progress')).toBe('')
  })

  it('updates the time of a running run every second and leaves the page alone otherwise', () => {
    start(0)
    let setProperty = vi.spyOn(get('.live-meter').style, 'setProperty')
    vi.advanceTimersByTime(1000)

    expect(setProperty).not.toHaveBeenCalled()
    sendState({ elapsed: 2000 })

    expect(text('.live-progress')).toBe('preparing · 2.0s')
    vi.advanceTimersByTime(999)

    expect(text('.live-progress')).toBe('preparing · 2.0s')
    vi.advanceTimersByTime(1)

    expect(text('.live-progress')).toBe('preparing · 3.0s')
    sendState({ outcome: 'stopped', status: 'idle', elapsed: null })
    setProperty.mockClear()
    vi.advanceTimersByTime(5000)

    expect(setProperty).not.toHaveBeenCalled()
    expect(text('.live-progress')).toBe('')
  })

  it('starts the progress again for another run and after a lost connection, but keeps it while the run stops', () => {
    start(0)
    sendState()
    sendRun(1, 0, { kind: 'dry-start', files: 2 })
    sendRun(1, 10, { kind: 'unit-end', duration: null, unit: null })
    sendRun(1, 12, { kind: 'unit-end', duration: null, unit: null })
    vi.advanceTimersToNextFrame()

    expect(text('.live-progress')).toBe('dry run · 2 test files · 0.0s')
    sendState({ status: 'stopping', elapsed: 16 })

    expect(text('.live-status')).toBe('Stopping mootant run src')
    expect(text('.live-progress')).toBe('dry run · 2 test files · 0.0s')
    lose()
    sendState({ status: 'stopping', elapsed: 400 })

    expect(text('.live-progress')).toBe('preparing · 0.4s')
    sendRun(1, 0, { kind: 'dry-start', files: 2 })
    sendRun(1, 10, { kind: 'unit-end', duration: null, unit: null })
    sendRun(1, 12, { kind: 'unit-end', duration: null, unit: null })
    vi.advanceTimersToNextFrame()

    expect(text('.live-progress')).toBe('dry run · 2 test files · 0.4s')
    sendState({ elapsed: 0, run: 2 })

    expect(text('.live-progress')).toBe('preparing · 0.0s')
  })

  it('tells how to end Mootant once a run takes a few seconds to stop, until it ends or another run stops', () => {
    let hint =
      'Still stopping mootant run src. If it does not end, press Ctrl+C in the terminal to end Mootant.'
    start(0)
    sendState()
    sendState({ status: 'stopping', elapsed: 16 })
    vi.advanceTimersByTime(4999)

    expect(text('.live-status')).toBe('Stopping mootant run src')
    vi.advanceTimersByTime(1000)

    expect(text('.live-status')).toBe(hint)
    lose()
    sendState({ status: 'stopping', elapsed: 6000 })

    expect(text('.live-status')).toBe(hint)
    sendState({ status: 'stopping', elapsed: 0, run: 2 })

    expect(text('.live-status')).toBe('Stopping mootant run src')
    vi.advanceTimersByTime(5000)
    sendState({ outcome: 'stopped', status: 'idle', elapsed: null, run: 2 })
    sendState({ run: 3 })
    sendState({ status: 'stopping', run: 3 })

    expect(text('.live-status')).toBe('Stopping mootant run src')
  })

  it('loads the page again when the server has another report than the one it shows, keeping the notification of its run for the load', () => {
    start(1)
    sendState({ report: 1 })
    emit('report', { report: 1 })

    expect(location.reload).not.toHaveBeenCalled()
    emit('report', { report: 2 })

    expect(location.reload).toHaveBeenCalledExactlyOnceWith()
    expect(
      JSON.parse(sessionStorage.getItem('mootant-live-toast')!),
    ).toStrictEqual({
      title: 'Done: mootant run src',
      kind: 'done',
      text: null,
    })
    sessionStorage.clear()
    sendState({
      command: 'mootant run src/a.ts',
      outcome: 'done',
      status: 'idle',
      elapsed: null,
      report: 2,
    })

    expect(location.reload).toHaveBeenCalledTimes(2)
    expect(
      JSON.parse(sessionStorage.getItem('mootant-live-toast')!),
    ).toStrictEqual({
      title: 'Done: mootant run src/a.ts',
      kind: 'done',
      text: null,
    })
    expect(text('.live-status')).toBe('Running mootant run src')
    expect(readToasts()).toStrictEqual([])
  })

  it('loads the page again without a notification when no run of the new report is known', () => {
    start(1)
    emit('report', { report: 2 })
    sendState({ report: 2, run: 2 })

    expect(location.reload).toHaveBeenCalledTimes(2)
    expect(sessionStorage.getItem('mootant-live-toast')).toBeNull()
  })

  it('shows the notification kept for the load once, and loads without it when the storage fails', () => {
    sessionStorage.setItem(
      'mootant-live-toast',
      JSON.stringify({
        title: 'Done: mootant run src',
        kind: 'done',
        text: null,
      }),
    )
    start(1)

    expect(readToasts()).toStrictEqual(['done: Done: mootant run src'])
    expect(sessionStorage.getItem('mootant-live-toast')).toBeNull()
    sessionStorage.setItem('mootant-live-toast', '{')
    start(1)

    expect(readToasts()).toStrictEqual([])
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('The quota is exceeded.')
    })
    idle()
    emit('report', { report: 2 })

    expect(location.reload).toHaveBeenCalledExactlyOnceWith()
  })

  it('loads the page before the first run again once the first run ends', () => {
    start(0)
    sendState({ outcome: 'done', status: 'idle', elapsed: null, report: 1 })

    expect(location.reload).toHaveBeenCalledExactlyOnceWith()
    expect(sessionStorage.getItem('mootant-live-toast')).toBe(
      '{"title":"Done: mootant run src","kind":"done","text":null}',
    )
    expect(text('.live-status')).toBe('')
    expect(readInert()).toStrictEqual({ stop: 'true', run: 'true' })
  })

  it('sends what each button asks for with the token of the session, and opens a file it runs', async () => {
    start(1)
    idle()
    await open('/mutant/survived0001')
    click('[data-live-run] svg')
    idle()
    click('[data-live-path="src"]')

    expect(location.hash).toBe('#/mutant/survived0001')
    idle()
    click('[data-live-mutant]')
    idle()
    click('[data-live-path="src/cart.ts"] svg')

    expect(location.hash).toBe('#/file/src/cart.ts')
    sendState({ report: 1, run: 2 })
    click('[data-live-stop]')
    await settle()

    expect(vi.mocked(fetch).mock.calls).toStrictEqual([
      ['/run', createRequest('{}')],
      ['/run', createRequest('{"paths":["src"]}')],
      ['/run', createRequest('{"mutantIds":["survived0001"]}')],
      ['/run', createRequest('{"paths":["src/cart.ts"]}')],
      ['/stop', createRequest('{}')],
    ])
    expect(readToasts()).toStrictEqual([])
  })

  it('shows a loader on Run of the header while any run goes, and on the buttons of what this page asked to run until it ends', async () => {
    location.hash = '#/mutant/survived0001'
    start(1)
    idle()
    let free = {
      'src/cart.ts': 'player-play',
      survived0001: 'refresh',
      run: 'player-play',
      src: 'player-play',
    }

    expect(readIcons()).toStrictEqual(free)
    click('[data-live-mutant]')

    expect(readIcons()).toStrictEqual({ ...free, survived0001: 'loader' })
    expect(readInert()).toStrictEqual({
      'src/cart.ts': 'true',
      survived0001: 'true',
      stop: 'true',
      run: 'true',
      src: 'true',
    })
    sendState({ report: 1, run: 2 })

    expect(readIcons()).toStrictEqual({
      ...free,
      survived0001: 'loader',
      run: 'loader',
    })
    await open('/file/src/cart.ts')
    await open('/mutant/survived0001')

    expect(readIcons()).toStrictEqual({
      ...free,
      survived0001: 'loader',
      run: 'loader',
    })
    sendState({
      outcome: 'stopped',
      status: 'idle',
      elapsed: null,
      report: 1,
      run: 2,
    })

    expect(readIcons()).toStrictEqual(free)
    sendState({ report: 1, run: 3 })

    expect(readIcons()).toStrictEqual({ ...free, run: 'loader' })
    sendState({
      outcome: 'stopped',
      status: 'idle',
      elapsed: null,
      report: 1,
      run: 3,
    })
    click('[data-live-path="src"]')

    expect(readIcons()).toStrictEqual({
      ...free,
      'src/cart.ts': 'loader',
      src: 'loader',
    })
  })

  it('sends nothing for a button that does nothing for now or a click elsewhere', async () => {
    start(1)
    await open('/mutant/survived0001')
    click('[data-live-run]')
    click('[data-live-path="src"]')
    click('[data-live-mutant]')
    sendState({ outcome: 'done', status: 'idle', elapsed: null, report: 1 })
    click('[data-live-stop]')
    click('.live-status')
    click('#main')
    sendState({ report: 1, run: 2 })
    click('[data-live-run]')
    click('[data-live-path="src/cart.ts"]')
    click('[data-live-mutant]')
    lose()
    click('[data-live-run]')
    click('[data-live-stop]')
    await settle()

    expect(fetch).not.toHaveBeenCalled()
    expect(location.hash).toBe('#/mutant/survived0001')
  })

  it('notifies why the server refused a request and frees the buttons again', async () => {
    start(0)
    sendState({ status: 'idle', command: null, elapsed: null, run: 0 })
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response('{"message":"A run goes already."}', { status: 409 }),
    )
    click('[data-live-run]')

    expect(readInert()).toStrictEqual({ stop: 'true', run: 'true' })
    expect(readIcons()).toStrictEqual({ run: 'loader' })
    await settle()

    expect(readToasts()).toStrictEqual(['error: A run goes already.'])
    expect(readInert()).toStrictEqual({ stop: 'true', run: 'false' })
    expect(readIcons()).toStrictEqual({ run: 'player-play' })
  })

  it('follows the events only while the page is visible, and starts the progress again on a new connection', () => {
    start(0)
    sendState()
    sendRun(1, 0, { kind: 'dry-start', files: 2 })
    vi.advanceTimersToNextFrame()
    let visibility = vi
      .spyOn(document, 'visibilityState', 'get')
      .mockReturnValue('hidden')
    document.dispatchEvent(new Event('visibilitychange'))
    document.dispatchEvent(new Event('visibilitychange'))

    expect(sources).toHaveLength(1)
    expect(sources[0]!.close).toHaveBeenCalledExactlyOnceWith()
    visibility.mockReturnValue('visible')
    document.dispatchEvent(new Event('visibilitychange'))
    document.dispatchEvent(new Event('visibilitychange'))

    expect(sources).toHaveLength(2)
    expect(sources[1]!.url).toBe('/events')
    expect(sources[1]!.close).not.toHaveBeenCalled()
    expect(text('.live-progress')).toBe('dry run · 0.0s')
    sendState({ elapsed: 16 })

    expect(text('.live-progress')).toBe('preparing · 0.0s')
  })

  it('connects a page that starts hidden once it shows', () => {
    let visibility = vi
      .spyOn(document, 'visibilityState', 'get')
      .mockReturnValue('hidden')
    start(0)

    expect(sources).toStrictEqual([])
    visibility.mockReturnValue('visible')
    document.dispatchEvent(new Event('visibilitychange'))

    expect(sources.map(source => source.url)).toStrictEqual(['/events'])
  })

  it('adds the buttons of the runs to the file list and the mutant panel that a route shows', async () => {
    start(1)

    expect(readInert()).toStrictEqual({ stop: 'true', run: 'true' })
    await open('/files')

    expect(readInert()).toStrictEqual({
      'src/cart.ts': 'true',
      stop: 'true',
      run: 'true',
      src: 'true',
    })
    sendState({ outcome: 'done', status: 'idle', elapsed: null, report: 1 })
    await open('/mutant/survived0001')

    expect(readInert()).toStrictEqual({
      'src/cart.ts': 'false',
      survived0001: 'false',
      stop: 'true',
      run: 'false',
      src: 'false',
    })
    expect(text('#panel [data-live-mutant]')).toBe('Re-check')
  })
})
