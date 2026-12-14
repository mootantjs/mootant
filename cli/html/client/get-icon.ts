import externalLink from '@mootant/ui/icons/external-link.svg?raw'
import chevronRight from '@mootant/ui/icons/chevron-right.svg?raw'
import arrowRight from '@mootant/ui/icons/arrow-right.svg?raw'
import volumeOff from '@mootant/ui/icons/volume-off.svg?raw'
import arrowLeft from '@mootant/ui/icons/arrow-left.svg?raw'
import copyCheck from '@mootant/ui/icons/copy-check.svg?raw'
import hourglass from '@mootant/ui/icons/hourglass.svg?raw'
import download from '@mootant/ui/icons/download.svg?raw'
import stack from '@mootant/ui/icons/stack-2.svg?raw'
import filter from '@mootant/ui/icons/filter.svg?raw'
import search from '@mootant/ui/icons/search.svg?raw'
import crown from '@mootant/ui/icons/crown.svg?raw'
import equal from '@mootant/ui/icons/equal.svg?raw'
import cross from '@mootant/ui/icons/cross.svg?raw'
import copy from '@mootant/ui/icons/copy.svg?raw'
import moon from '@mootant/ui/icons/moon.svg?raw'
import ban from '@mootant/ui/icons/ban.svg?raw'
import sun from '@mootant/ui/icons/sun.svg?raw'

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
