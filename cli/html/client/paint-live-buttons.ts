import type { getRunBody } from './get-run-body'

import { createElement } from './create-element'
import { getLiveIcon } from './get-live-icon'

/**
 * State of the page that the buttons of the runs show.
 */
interface LiveButtons {
  /**
   * What this page asked to run, while the run may still go, or null.
   */
  asked: ReturnType<typeof getRunBody> | null

  /**
   * Whether a run goes.
   */
  running: boolean

  /**
   * Whether the buttons do nothing for now.
   */
  inert: boolean
}

/**
 * Sets the buttons that start runs on the page of `mootant run --ui`: whether
 * they do nothing for now, and which of them show a loader in place of their
 * icon. Run of the header shows it while any run goes; while a run this page
 * asked for goes, so do the button of each folder and file in its paths and the
 * button of each of its mutants. Only an icon that changes is replaced, so the
 * page sees no change otherwise.
 *
 * @param document - Page of the report.
 * @param state - What the buttons show.
 */
export function paintLiveButtons(document: Document, state: LiveButtons): void {
  let { running, asked, inert } = state
  for (let button of document.querySelectorAll<HTMLElement>(
    '[data-live-run], [data-live-path], [data-live-mutant]',
  )) {
    button.setAttribute('aria-disabled', String(inert))
    let { liveMutant, livePath } = button.dataset
    let name: 'player-play' | 'refresh' | 'loader' = 'player-play'
    if (livePath !== undefined) {
      if (
        asked?.paths?.some(
          target => livePath === target || livePath.startsWith(`${target}/`),
        )
      ) {
        name = 'loader'
      }
    } else if (liveMutant === undefined) {
      if (running || JSON.stringify(asked) === '{}') {
        name = 'loader'
      }
    } else {
      name = asked?.mutantIds?.includes(liveMutant) ? 'loader' : 'refresh'
    }
    let icon = button.querySelector('.icon')!
    if (!icon.classList.contains(`icon-${name}`)) {
      icon.replaceWith(createElement(document, getLiveIcon(name)))
    }
  }
}
