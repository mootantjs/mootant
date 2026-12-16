import alertTriangle from '@mootant/design/icons/alert-triangle.svg?raw'
import circleCheck from '@mootant/design/icons/circle-check.svg?raw'
import playerStop from '@mootant/design/icons/player-stop.svg?raw'
import playerPlay from '@mootant/design/icons/player-play.svg?raw'
import refresh from '@mootant/design/icons/refresh.svg?raw'
import loader from '@mootant/design/icons/loader.svg?raw'
import cross from '@mootant/design/icons/cross.svg?raw'

/**
 * Icons of the docs that only the page of `mootant run --ui` uses, by name; the
 * report file keeps its own set (`getIcon`).
 */
const ICONS = {
  'alert-triangle': alertTriangle,
  'circle-check': circleCheck,
  'player-play': playerPlay,
  'player-stop': playerStop,
  refresh,
  loader,
  cross,
}

/**
 * Returns the markup of an icon of the live page, hidden from assistive
 * technology and with a class to size it, as `getIcon` does.
 *
 * @param name - Name of the icon file of `@mootant/design`.
 * @returns SVG markup with the classes `icon` and `icon-<name>`.
 */
export function getLiveIcon(name: keyof typeof ICONS): string {
  return ICONS[name]
    .trim()
    .replaceAll(/\s+(?:height|width)="\d+"/gu, '')
    .replace('<svg', `<svg class="icon icon-${name}" aria-hidden="true"`)
}
