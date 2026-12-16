// @vitest-environment happy-dom
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'

import type { LiveData } from '../../../../types/html/live-data'

import { startReport } from '../../../../cli/html/client/start-report'
import { startLive } from '../../../../cli/html/client/start-live'
import { setMarkup } from '../../../../cli/html/client/set-markup'

vi.mock(import('../../../../cli/html/client/start-report'), () => ({
  startReport: vi.fn<typeof startReport>(),
}))
vi.mock(import('../../../../cli/html/client/start-live'), () => ({
  startLive: vi.fn<typeof startLive>(),
}))

/**
 * Puts a page of `mootant run --ui` in the document.
 *
 * @param report - Number of the report the page shows.
 * @returns What the page reads besides the report.
 */
function renderPage(report: number): LiveData {
  let data: LiveData = { command: 'mootant run src', token: 'f00d', report }
  setMarkup(
    document.body,
    `<div id="app"></div><script type="application/json" id="report-data">{}</script><script type="application/json" id="live-data">${JSON.stringify(data)}</script>`,
  )
  return data
}

describe('live', () => {
  let hashes: string[] = []

  beforeEach(() => {
    vi.resetModules()
    hashes = []
    vi.mocked(startReport).mockImplementation(() => {
      hashes.push(location.hash)
    })
  })

  afterEach(() => {
    vi.mocked(startReport).mockReset()
    vi.mocked(startLive).mockClear()
    history.replaceState(null, '', location.pathname)
  })

  it('opens the file list before the report starts when nothing has run', async () => {
    let data = renderPage(0)
    await import('../../../../cli/html/client/live')

    expect(hashes).toStrictEqual(['#/files'])
    expect(startReport).toHaveBeenCalledExactlyOnceWith(document)
    expect(startLive).toHaveBeenCalledExactlyOnceWith(document, data)
    expect(vi.mocked(startReport).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(startLive).mock.invocationCallOrder[0]!,
    )
  })

  it('keeps a location that names a page before the first run', async () => {
    renderPage(0)
    history.replaceState(null, '', '#/mutators')
    await import('../../../../cli/html/client/live')

    expect(hashes).toStrictEqual(['#/mutators'])
  })

  it('keeps the overview once a run has ended', async () => {
    let data = renderPage(1)
    await import('../../../../cli/html/client/live')

    expect(hashes).toStrictEqual([''])
    expect(startLive).toHaveBeenCalledExactlyOnceWith(document, data)
  })
})
