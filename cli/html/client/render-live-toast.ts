import type { LiveToast } from '../../../types/html/live-toast'

import { getLiveIcon } from './get-live-icon'
import { escapeHtml } from './escape-html'

/**
 * Icon of each kind of notification.
 */
const ICONS = {
  error: 'alert-triangle',
  stopped: 'player-stop',
  done: 'circle-check',
} as const

/**
 * Renders a notification of the page of `mootant run --ui`: its icon, what
 * happened, why when the server tells it, and a button that closes it.
 *
 * @param toast - Notification.
 * @returns HTML of the notification.
 */
export function renderLiveToast(toast: LiveToast): string {
  let text =
    toast.text === null ?
      ''
    : `<p class="live-toast-text">${escapeHtml(toast.text)}</p>`
  return `<div class="live-toast" data-kind="${toast.kind}">${getLiveIcon(ICONS[toast.kind])}<div class="live-toast-body"><p class="live-toast-title">${escapeHtml(toast.title)}</p>${text}</div><button class="live-toast-close" type="button" data-live-close aria-label="Close" title="Close">${getLiveIcon('cross')}</button></div>`
}
