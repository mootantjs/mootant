import externalLink from '@mootant/design/icons/external-link.svg?raw'
import chevronRight from '@mootant/design/icons/chevron-right.svg?raw'
import arrowRight from '@mootant/design/icons/arrow-right.svg?raw'
import volumeOff from '@mootant/design/icons/volume-off.svg?raw'
import arrowLeft from '@mootant/design/icons/arrow-left.svg?raw'
import copyCheck from '@mootant/design/icons/copy-check.svg?raw'
import hourglass from '@mootant/design/icons/hourglass.svg?raw'
import download from '@mootant/design/icons/download.svg?raw'
import stack from '@mootant/design/icons/stack-2.svg?raw'
import filter from '@mootant/design/icons/filter.svg?raw'
import search from '@mootant/design/icons/search.svg?raw'
import crown from '@mootant/design/icons/crown.svg?raw'
import equal from '@mootant/design/icons/equal.svg?raw'
import cross from '@mootant/design/icons/cross.svg?raw'
import copy from '@mootant/design/icons/copy.svg?raw'
import moon from '@mootant/design/icons/moon.svg?raw'
import ban from '@mootant/design/icons/ban.svg?raw'
import sun from '@mootant/design/icons/sun.svg?raw'

/**
 * Icons of the docs the report uses, by name.
 */
const ICONS = {
  'external-link': externalLink,
  'chevron-right': chevronRight,
  'arrow-right': arrowRight,
  'volume-off': volumeOff,
  'copy-check': copyCheck,
  'arrow-left': arrowLeft,
  'stack-2': stack,
  hourglass,
  download,
  search,
  filter,
  crown,
  equal,
  cross,
  copy,
  moon,
  ban,
  sun,
}

/**
 * Name of an icon of the report.
 */
type IconName = keyof typeof ICONS

/**
 * Returns the markup of an icon of the docs, hidden from assistive technology
 * and with a class to size it.
 *
 * @param name - Name of the icon file in `cli/html/icons`.
 * @returns SVG markup with the classes `icon` and `icon-<name>`.
 */
export function getIcon(name: IconName): string {
  return ICONS[name]
    .trim()
    .replaceAll(/\s+(?:height|width)="\d+"/gu, '')
    .replace('<svg', `<svg class="icon icon-${name}" aria-hidden="true"`)
}
