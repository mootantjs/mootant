import jetbrainsMono from '@mootant/design/fonts/jetbrains-mono.woff2?inline'
import soraRegular from '@mootant/design/fonts/sora-regular.woff2?inline'
import soraBold from '@mootant/design/fonts/sora-bold.woff2?inline'
import scrollbar from '@mootant/design/styles/scrollbar.css?raw'
import colors from '@mootant/design/styles/colors.css?raw'
import spaces from '@mootant/design/styles/spaces.css?raw'
import fonts from '@mootant/design/styles/fonts.css?raw'
import sizes from '@mootant/design/styles/sizes.css?raw'
import base from '@mootant/design/styles/base.css?raw'

import type { HtmlReport } from '../../types/report/html-report'
import type { LiveData } from '../../types/html/live-data'

import { serializeReportData } from './serialize-report-data'
import { escapeHtml } from './client/escape-html'
import favicon from './favicon.svg?inline'
import styles from './report.css?raw'

/**
 * Picks the theme before the first paint, as the docs do: the one chosen with
 * the toggle, else the system one. Storage may be unavailable for a file.
 */
const THEME_SCRIPT = `try{let t=localStorage.getItem('mootant-report-theme');document.documentElement.dataset.theme=t==='dark'||t==='light'?t:matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'}catch{document.documentElement.dataset.theme=matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'}`

/**
 * Fonts of `@mootant/design`, embedded so that the report opens offline.
 */
const FONT_FACES = [
  ['Sora', 'normal', soraRegular],
  ['Sora', 'bold', soraBold],
  ['JetBrains Mono', 'normal', jetbrainsMono],
]
  .map(
    ([family, weight, source]) =>
      `@font-face{font-family:'${family}';font-weight:${weight};font-display:swap;src:url(${source}) format('woff2')}`,
  )
  .join('')

/**
 * Parts of a page of the HTML report.
 */
interface ReportPage {
  /**
   * What only the page of `mootant run --ui` has, its styles and its data, or
   * null for the report file.
   */
  live: { styles: string; data: LiveData } | null

  /**
   * Data of the report.
   */
  report: HtmlReport

  /**
   * Client that renders the page, bundled into one script.
   */
  client: string
}

/**
 * Builds a page of the HTML report as one document that needs nothing else: the
 * tokens, base styles and fonts of `@mootant/design`, the styles and icon of
 * the report, its data as JSON in a `<script type="application/json">` element,
 * and the client that renders the pages from it. The `@font-face` rules of
 * `@mootant/design` are dropped, since their files are not next to the page;
 * the fonts come embedded instead. The live page adds its styles after those of
 * the report and its data in a second JSON element.
 *
 * @param page - Client, report and live parts of the page.
 * @returns Text of the HTML document.
 */
export function formatReportPage(page: ReportPage): string {
  let { client, report, live } = page
  let tokens = fonts.replaceAll(/@font-face\s*\{[^}]*\}/gu, '')
  let { project, version } = report.meta
  let data = [
    ['report-data', serializeReportData(report)],
    ...(live ? [['live-data', serializeReportData(live.data)]] : []),
  ]
    .map(
      ([id, json]) =>
        `<script type="application/json" id="${id}">${json}</script>\n`,
    )
    .join('')
  return `<!doctype html>
<html lang="en" data-theme="light">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="generator" content="mootant ${escapeHtml(version)}">
<title>${escapeHtml(project)} · mootant report</title>
<link rel="icon" href="${favicon}">
<script>${THEME_SCRIPT}</script>
<style>${FONT_FACES}${colors}${spaces}${sizes}${tokens}${base}${scrollbar}${styles}${live?.styles ?? ''}</style>
</head>
<body>
<noscript>The report needs JavaScript to show its pages.</noscript>
<div id="app"></div>
${data}<script>${client.replaceAll('</script', String.raw`<\/script`)}</script>
</body>
</html>
`
}
