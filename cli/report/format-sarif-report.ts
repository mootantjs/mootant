import { pathToFileURL } from 'node:url'
import path from 'node:path'

import type { ListReportMutator } from '../../types/report/list-report-mutator'
import type { RunReportMutant, RunReport } from '../../types/report/run-report'
import type { createGitLocator } from './create-git-locator'

import { ACTIONABLE_STATUSES } from './actionable-statuses'
import { getChangedRegion } from './get-changed-region'
import { formatGithubBody } from './format-github-body'
import { homepage, version } from '../../package.json'
import { sortByLocation } from './sort-by-location'
import { describeMutant } from './describe-mutant'
import { getGithubPath } from './get-github-path'

/**
 * Most results the log holds: GitHub shows no more of a run and rejects a run
 * of more than 25,000.
 */
const MAX_RESULTS = 5000

/**
 * Most characters of a rule description GitHub takes, counted in UTF-16 code
 * units, which are never fewer than the characters.
 */
const MAX_DESCRIPTION_LENGTH = 1024

/**
 * Braces, which start and end a placeholder such as `{0}` in a SARIF message.
 */
const BRACES = /[{}]/gu

/**
 * Square brackets, which start a link such as `[text](1)` in a SARIF message.
 */
const BRACKETS = /[[\]]/gu

/**
 * Characters of the address of a page that a URI (RFC 3986) does not allow
 * where they stand: all but its unreserved and reserved characters, a percent
 * sign that starts no escape, a number sign after the one that starts the
 * fragment, and square brackets past the host, which only an IPv6 address
 * holds.
 */
const NOT_URI =
  /[^\w!#$%&'()*+,\-./:;=?@[\]~]|%(?![\dA-Fa-f]{2})|(?<=#.*)#|(?<=:\/\/[^/]*\/.*)[[\]]/gu

/**
 * Splits text into the characters a reader sees.
 */
let segmenter = new Intl.Segmenter()

/**
 * Rule of a SARIF log: a mutator.
 */
interface SarifRule {
  /**
   * Description of the mutator.
   */
  shortDescription: { text: string }

  /**
   * Description of the mutator.
   */
  fullDescription: { text: string }

  /**
   * Description of the mutator and the address of its page.
   */
  help: { text: string }

  /**
   * Address of the page of the mutator, when it has one.
   */
  helpUri?: string

  /**
   * Id of the mutator.
   */
  id: string
}

/**
 * SARIF log with the results of a run, and how many results it left out.
 */
interface SarifReport {
  /**
   * Results left out past the most GitHub shows.
   */
  omitted: number

  /**
   * JSON text of the log.
   */
  text: string
}

/**
 * Formats the mutants to act on as a SARIF 2.1.0 log for GitHub code scanning.
 * The tool is Mootant with its version and site, and each mutator of a result
 * is a rule with its description and the address of its page. Each mutant is a
 * result with its id as a partial fingerprint, which GitHub leaves aside for a
 * hash of the line it adds itself: its level is `error` for an error, else
 * `warning`; its message starts with a sentence that names the mutator and the
 * status, which GitHub shows as the title, then has the diff and notes
 * (`formatGithubBody`), escaped (`escapeMessage`); it points at the part the
 * mutant changes (`getChangedRegion`), its end column just past it, columns
 * counted in UTF-16 code units. Paths are relative to the root of the
 * repository, each segment percent-encoded, or `file:` addresses when its root
 * is unknown (`getGithubPath`); a file outside the repository is left out.
 * Results go by their places in the files (`sortByLocation`), mutants at one
 * place in the order of the report, so the results of one mutator on one line
 * keep their order whatever their statuses: GitHub matches their alerts between
 * uploads by that order. Past 5,000 results, the log keeps the errors first.
 * Lines are counted as git counts them (`createGitLocator`), which is also how
 * SARIF counts them when a log names no other line breaks.
 *
 * @param report - Report of a run.
 * @param base - Project root as `getRepositoryPath` gives it.
 * @param locate - Mover of report positions to the lines of git.
 * @returns The log and the number of results left out.
 */
export function formatSarifReport(
  report: RunReport,
  base: string,
  locate: ReturnType<typeof createGitLocator>,
): SarifReport {
  let actionable = new Set(ACTIONABLE_STATUSES)
  let listed = sortByLocation(
    report.mutants.filter(mutant => actionable.has(mutant.status)),
  ).flatMap(mutant => {
    let file = getGithubPath(mutant.file, base)
    return file === null ? [] : [{ mutant, file }]
  })
  let kept = new Set(
    listed
      .toSorted((left, right) => getRank(left.mutant) - getRank(right.mutant))
      .slice(0, MAX_RESULTS),
  )
  let results = listed.filter(entry => kept.has(entry))
  let mutators = new Map(report.mutators.map(mutator => [mutator.id, mutator]))
  let ruleIds = [...new Set(results.map(({ mutant }) => mutant.mutator))]
  let log = {
    runs: [
      {
        tool: {
          driver: {
            rules: ruleIds.map(id => formatRule(mutators.get(id)!)),
            informationUri: homepage,
            name: 'Mootant',
            version,
          },
        },
        results: results.map(({ mutant, file }) =>
          formatResult(mutant, file, locate),
        ),
        columnKind: 'utf16CodeUnits',
      },
    ],
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    version: '2.1.0',
  }
  return {
    text: `${JSON.stringify(log, null, 2)}\n`,
    omitted: listed.length - kept.size,
  }
}

/**
 * Formats a mutant as a SARIF result.
 *
 * @param mutant - Mutant to act on.
 * @param file - Path of its file in the repository, or absolute.
 * @param locate - Mover of report positions to the lines of git.
 * @returns SARIF result.
 */
function formatResult(
  mutant: RunReportMutant,
  file: string,
  locate: ReturnType<typeof createGitLocator>,
): object {
  let region = getChangedRegion(mutant, locate)
  return {
    locations: [
      {
        physicalLocation: {
          region: {
            endColumn: region.endColumn,
            startColumn: region.column,
            endLine: region.endLine,
            startLine: region.line,
          },
          artifactLocation: { uri: getUri(file) },
        },
      },
    ],
    message: {
      text: escapeMessage(
        `Mootant: ${describeMutant(mutant)}.\n\n${formatGithubBody(mutant)}`,
      ),
    },
    level: mutant.status === 'Error' ? 'error' : 'warning',
    partialFingerprints: { mootantMutantId: mutant.id },
    ruleId: mutant.mutator,
  }
}

/**
 * Describes a mutator as a rule: its description, or its id when the
 * description is empty, cut to the 1024 characters GitHub takes, and the
 * address of its page when it has one, written as a URI (`getPageUri`).
 *
 * @param mutator - Mutator of the report.
 * @returns SARIF reporting descriptor.
 */
function formatRule(mutator: ListReportMutator): SarifRule {
  let text = cutDescription(
    mutator.description === '' ? mutator.id : mutator.description,
  )
  let page = mutator.url === null ? null : getPageUri(mutator.url)
  return {
    help: { text: page === null ? text : `${text}\n\n${page}` },
    ...(page !== null && { helpUri: page }),
    shortDescription: { text },
    fullDescription: { text },
    id: mutator.id,
  }
}

/**
 * Cuts a rule description to the most characters GitHub takes, the last one an
 * ellipsis, between the characters a reader sees.
 *
 * @param description - Description of a mutator.
 * @returns The description, cut when too long.
 */
function cutDescription(description: string): string {
  if (description.length <= MAX_DESCRIPTION_LENGTH) {
    return description
  }
  let text = ''
  for (let { segment } of segmenter.segment(description)) {
    if (text.length + segment.length >= MAX_DESCRIPTION_LENGTH) {
      break
    }
    text += segment
  }
  return `${text}…`
}

/**
 * Builds the address of a file: its path with each segment percent-encoded,
 * which GitHub reads from the root of the repository, or a `file:` address for
 * an absolute path.
 *
 * @param file - Path of the file in the repository, or absolute.
 * @returns Relative or absolute address.
 */
function getUri(file: string): string {
  if (path.win32.isAbsolute(file)) {
    return pathToFileURL(file).href
  }
  return file.split('/').map(encodeURIComponent).join('/')
}

/**
 * Writes the address of a page as a URI (RFC 3986), which the SARIF schema asks
 * for: as `URL` writes it, which percent-encodes every character past ASCII,
 * with the characters it keeps that a URI does not allow, such as `{` in a host
 * or `[` in a query, percent-encoded too.
 *
 * @param url - Absolute `http` or `https` address, as a plugin must give it.
 * @returns The address as a URI.
 */
function getPageUri(url: string): string {
  let { href } = new URL(url)
  return href.replaceAll(NOT_URI, character => encodeURIComponent(character))
}

/**
 * Escapes text for a SARIF message as CodeQL does: each brace doubled, as SARIF
 * asks of every brace that is no placeholder, and a backslash before each
 * square bracket, so code such as `fns[0](1)` makes no link. The alert page of
 * GitHub shows the text as it was, its pull request annotations as escaped.
 *
 * @param text - Text of a message.
 * @returns The text escaped.
 */
function escapeMessage(text: string): string {
  return text.replaceAll(BRACES, '$&$&').replaceAll(BRACKETS, String.raw`\$&`)
}

/**
 * Ranks a mutant for the results the log keeps: an error first.
 *
 * @param mutant - Mutant to act on.
 * @returns 0 for an errored mutant, else 1.
 */
function getRank(mutant: RunReportMutant): number {
  return mutant.status === 'Error' ? 0 : 1
}
