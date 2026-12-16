import type { LiveData } from '../../../types/html/live-data'

import { startReport } from './start-report'
import { startLive } from './start-live'

let data = JSON.parse(
  document.querySelector('#live-data')!.textContent,
) as LiveData
if (data.report === 0 && location.hash === '') {
  history.replaceState(null, '', '#/files')
}
startReport(document)
startLive(document, data)
