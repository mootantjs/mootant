import { describe, expect, it } from 'vitest'
import { readFile } from 'node:fs/promises'
import addFormats from 'ajv-formats'
import path from 'node:path'
import Ajv from 'ajv'

import type {
  RunReportMutant,
  RunReport,
} from '../../../types/report/run-report'

import { formatSarifReport } from '../../../cli/report/format-sarif-report'
import { createGitLocator } from '../../../cli/report/create-git-locator'
import { createPriceReport } from '../../helpers/create-price-report'
import { createRunReport } from '../../helpers/create-run-report'
import { homepage, version } from '../../../package.json'

/**
 * Folder of the GitHub fixtures.
 */
const FIXTURES = path.join(import.meta.dirname, '../../fixtures/github')

/**
 * Locator of no file, which keeps every position as reports count it.
 */
const KEEP_POSITIONS = createGitLocator([])

/**
 * The line separator, U+2028, which ends a line of JavaScript but not of git.
 */
const LINE_SEPARATOR = '\u{2028}'

/**
 * Combining acute accent, which makes one character with the letter before it.
 */
const ACUTE_ACCENT = '\u{301}'

/**
 * Spaces after the sign of a diff line of the prototype, which kept the
 * indentation the lines share.
 */
const PROTOTYPE_INDENT = /(?<=^[+-]) +/u

/**
 * SARIF log with the fields the formatter writes.
 */
interface SarifLog {
  runs: {
    tool: {
      driver: {
        rules: {
          shortDescription?: { text: string }
          fullDescription?: { text: string }
          help?: { text: string }
          helpUri?: string
          id: string
        }[]
        informationUri: string
        version?: string
        name: string
      }
    }
    results: SarifResult[]
  }[]
}

/**
 * Result of a SARIF log, with the fields the formatter writes.
 */
interface SarifResult {
  locations: {
    physicalLocation: {
      region: {
        startColumn: number
        endColumn?: number
        startLine: number
        endLine?: number
      }
      artifactLocation: { uri: string }
    }
  }[]
  partialFingerprints: { mootantMutantId: string }
  message: { text: string }
  ruleId: string
  level: string
}

/**
 * Builds a run report whose mutants are copies of the survivor of
 * `createRunReport`, on line 4 of `src/cart.ts`.
 *
 * @param mutants - Fields of each copy that differ from the survivor.
 * @returns Report with those mutants only.
 */
function createSurvivors(mutants: Partial<RunReportMutant>[]): RunReport {
  let report = createRunReport()
  let survivor = report.mutants[2]!
  report.mutants = mutants.map((fields, index) => ({
    ...survivor,
    recheck: `mootant run src --mutant survived${String(index + 1).padStart(4, '0')}`,
    id: `survived${String(index + 1).padStart(4, '0')}`,
    ...fields,
  }))
  return report
}

/**
 * Formats a report as SARIF and reads the address of each result.
 *
 * @param report - Report of a run.
 * @param base - Project root as `getRepositoryPath` gives it.
 * @returns Addresses of the files of the results, in their order.
 */
function getUris(report: RunReport, base: string): string[] {
  return getResults(parse(report, base)).map(
    result => result.locations[0]!.physicalLocation.artifactLocation.uri,
  )
}

/**
 * Formats a report as SARIF and parses the log.
 *
 * @param report - Report of a run.
 * @param base - Project root as `getRepositoryPath` gives it.
 * @returns The log.
 */
function parse(report: RunReport, base = ''): SarifLog {
  return JSON.parse(
    formatSarifReport(report, base, KEEP_POSITIONS).text,
  ) as SarifLog
}

/**
 * Gets the results of a log.
 *
 * @param log - SARIF log.
 * @returns Results of its only run.
 */
function getResults(log: SarifLog): SarifResult[] {
  return log.runs[0]!.results
}

describe('formatSarifReport', () => {
  it('writes the mutants to act on as results of the rules of their mutators, by their places in the files', () => {
    let log = parse(createRunReport())
    let { driver } = log.runs[0]!.tool

    expect([driver.version, driver.informationUri]).toStrictEqual([
      version,
      homepage,
    ])

    driver.version = '<version>'

    expect(log).toMatchInlineSnapshot(`
      {
        "$schema": "https://json.schemastore.org/sarif-2.1.0.json",
        "runs": [
          {
            "columnKind": "utf16CodeUnits",
            "results": [
              {
                "level": "warning",
                "locations": [
                  {
                    "physicalLocation": {
                      "artifactLocation": {
                        "uri": "src/cart.ts",
                      },
                      "region": {
                        "endColumn": 22,
                        "endLine": 4,
                        "startColumn": 10,
                        "startLine": 4,
                      },
                    },
                  },
                ],
                "message": {
                  "text": "Mootant: comparison-operator (survived).

      - return size < limit
      + return size <= limit

      Extend: test/cart.test.ts, test/other.test.ts
      Covering test: test/cart.test.ts:12 "fits > small sizes"
      Re-check: mootant run src --mutant survived0001",
                },
                "partialFingerprints": {
                  "mootantMutantId": "survived0001",
                },
                "ruleId": "comparison-operator",
              },
              {
                "level": "error",
                "locations": [
                  {
                    "physicalLocation": {
                      "artifactLocation": {
                        "uri": "src/cart.ts",
                      },
                      "region": {
                        "endColumn": 22,
                        "endLine": 4,
                        "startColumn": 10,
                        "startLine": 4,
                      },
                    },
                  },
                ],
                "message": {
                  "text": "Mootant: conditional (error).

      - return size < limit
      + return true

      Reason: Tries of test/cart.test.ts went missing twice.
      Re-check: mootant run src --mutant errored00001",
                },
                "partialFingerprints": {
                  "mootantMutantId": "errored00001",
                },
                "ruleId": "conditional",
              },
              {
                "level": "warning",
                "locations": [
                  {
                    "physicalLocation": {
                      "artifactLocation": {
                        "uri": "src/cart.ts",
                      },
                      "region": {
                        "endColumn": 25,
                        "endLine": 6,
                        "startColumn": 20,
                        "startLine": 6,
                      },
                    },
                  },
                ],
                "message": {
                  "text": "Mootant: arithmetic-operator (no coverage).

      - export let ratio = 2 * 3
      + export let ratio = 2 / 3

      No test file reaches this code yet
      Re-check: mootant run src --mutant uncovered001",
                },
                "partialFingerprints": {
                  "mootantMutantId": "uncovered001",
                },
                "ruleId": "arithmetic-operator",
              },
            ],
            "tool": {
              "driver": {
                "informationUri": "https://mootant.org",
                "name": "Mootant",
                "rules": [
                  {
                    "fullDescription": {
                      "text": "Changes a comparison operator.",
                    },
                    "help": {
                      "text": "Changes a comparison operator.",
                    },
                    "id": "comparison-operator",
                    "shortDescription": {
                      "text": "Changes a comparison operator.",
                    },
                  },
                  {
                    "fullDescription": {
                      "text": "Replaces a condition with true or false.",
                    },
                    "help": {
                      "text": "Replaces a condition with true or false.",
                    },
                    "id": "conditional",
                    "shortDescription": {
                      "text": "Replaces a condition with true or false.",
                    },
                  },
                  {
                    "fullDescription": {
                      "text": "Swaps an arithmetic operator.",
                    },
                    "help": {
                      "text": "Swaps an arithmetic operator.",
                    },
                    "id": "arithmetic-operator",
                    "shortDescription": {
                      "text": "Swaps an arithmetic operator.",
                    },
                  },
                ],
                "version": "<version>",
              },
            },
          },
        ],
        "version": "2.1.0",
      }
    `)
  })

  it('writes a log that the SARIF 2.1.0 schema accepts', async () => {
    let schema = JSON.parse(
      await readFile(path.join(FIXTURES, 'sarif-schema-2.1.0.json'), 'utf8'),
    ) as object
    let ajv = new Ajv({ allErrors: true })
    addFormats(ajv)
    let validate = ajv.compile(schema)
    let pages = [
      'https://mootant.org/mutators/comparison-operator',
      'https://example.org/ü',
      'https://example.org/docs?ids[]=a',
      'https://example.org/a|b^c?x={y}&z=%zz#f#g',
      'https://a{b}.example.org/[x]',
      'https://a%zz@[::1]/',
    ].map(url => {
      let report = createRunReport()
      report.mutators[2]!.url = url
      return parse(report)
    })

    for (let log of [
      ...pages,
      parse(createPriceReport()),
      parse(createSurvivors([]), '/work/my app'),
      parse(createSurvivors([{}]), '/work/my app'),
    ]) {
      validate(log)

      expect(validate.errors).toBeNull()
    }
  })

  it('makes a result of each mutant, at the part it changes and at its level, also of two mutants of one mutator on one line', () => {
    let report = createSurvivors([
      {},
      {
        message: 'Tries went missing.',
        status: 'Error',
        endColumn: 38,
        column: 26,
      },
    ])
    let results = getResults(parse(report))

    expect(
      results.map(({ partialFingerprints, locations, ruleId, level }) => [
        level,
        ruleId,
        partialFingerprints.mootantMutantId,
        locations[0]!.physicalLocation.region,
      ]),
    ).toStrictEqual([
      [
        'warning',
        'comparison-operator',
        'survived0001',
        { startColumn: 10, endColumn: 22, startLine: 4, endLine: 4 },
      ],
      [
        'error',
        'comparison-operator',
        'survived0002',
        { startColumn: 26, endColumn: 38, startLine: 4, endLine: 4 },
      ],
    ])
    expect(
      results.map(({ message }) => message.text.split('\n', 1)[0]),
    ).toStrictEqual([
      'Mootant: comparison-operator (survived).',
      'Mootant: comparison-operator (error).',
    ])
  })

  it('keeps 5,000 results, the errors among them, by their places, and counts the others', () => {
    let survivors = Array.from({ length: 5001 }, (_, index) => ({
      endLine: index + 1,
      line: index + 1,
    }))
    let report = createSurvivors([
      ...survivors,
      { status: 'Error', endLine: 9000, line: 9000 },
    ])
    let { omitted, text } = formatSarifReport(report, '', KEEP_POSITIONS)
    let results = getResults(JSON.parse(text) as SarifLog)

    expect(omitted).toBe(2)
    expect(results).toHaveLength(5000)
    expect(
      results
        .slice(-2)
        .map(({ locations, level }) => [
          level,
          locations[0]!.physicalLocation.region.startLine,
        ]),
    ).toStrictEqual([
      ['warning', 4999],
      ['error', 9000],
    ])
  })

  it('keeps the order of the results of one mutator on one line whatever their statuses, which GitHub matches alerts by', () => {
    let statuses: RunReportMutant['status'][][] = [
      ['Survived', 'Survived', 'Survived'],
      ['Survived', 'Survived', 'Error'],
      ['NoCoverage', 'Error', 'Survived'],
    ]

    for (let list of statuses) {
      let report = createSurvivors(list.map(status => ({ status })))

      expect(
        getResults(parse(report)).map(
          ({ partialFingerprints }) => partialFingerprints.mootantMutantId,
        ),
      ).toStrictEqual(['survived0001', 'survived0002', 'survived0003'])
    }
  })

  it('writes paths from the root of the repository with each segment encoded, file addresses for absolute ones, and leaves out files outside the repository', () => {
    let report = createSurvivors([
      { file: 'src/a b#c%.ts' },
      { file: '../shared/a.ts' },
    ])

    expect(getUris(report, '')).toStrictEqual(['src/a%20b%23c%25.ts'])
    expect(getUris(report, 'packages/app')).toStrictEqual([
      'packages/app/src/a%20b%23c%25.ts',
      'packages/shared/a.ts',
    ])
    expect(getUris(report, '/work/my app')).toStrictEqual([
      'file:///work/my%20app/src/a%20b%23c%25.ts',
      'file:///work/shared/a.ts',
    ])
    expect(formatSarifReport(report, '', KEEP_POSITIONS).omitted).toBe(0)
  })

  it('counts lines as git does, which GitHub shows', () => {
    let report = createSurvivors([
      { file: 'src/a.ts', endColumn: 15, endLine: 3, column: 9, line: 3 },
      { file: 'src/a.ts', endColumn: 14, endLine: 2, column: 8, line: 2 },
    ])
    let locate = createGitLocator([
      {
        source: `let a = '${LINE_SEPARATOR}', b = n > 10\nlet c = n > 20\n`,
        file: 'src/a.ts',
      },
    ])
    let log = JSON.parse(formatSarifReport(report, '', locate).text) as SarifLog

    expect(
      getResults(log).map(
        result => result.locations[0]!.physicalLocation.region,
      ),
    ).toStrictEqual([
      { startColumn: 18, endColumn: 24, startLine: 1, endLine: 1 },
      { startColumn: 9, endColumn: 15, startLine: 2, endLine: 2 },
    ])
  })

  it('describes a mutator by its id when it has no description, cuts a long one, and gives its page only when it has one', () => {
    let report = createSurvivors([{}, { mutator: 'conditional' }])
    report.mutators[2]!.url = 'https://mootant.org/mutators/comparison-operator'
    report.mutators[2]!.description = 'a'.repeat(2000)
    report.mutators[3]!.description = ''
    let [long, empty] = parse(report).runs[0]!.tool.driver.rules

    expect(long!.shortDescription!.text).toBe(`${'a'.repeat(1023)}…`)
    expect(long!.fullDescription).toStrictEqual(long!.shortDescription)
    expect(long!.help!.text).toBe(
      `${'a'.repeat(1023)}…\n\nhttps://mootant.org/mutators/comparison-operator`,
    )
    expect(long!.helpUri).toBe(
      'https://mootant.org/mutators/comparison-operator',
    )
    expect(empty).toStrictEqual({
      shortDescription: { text: 'conditional' },
      fullDescription: { text: 'conditional' },
      help: { text: 'conditional' },
      id: 'conditional',
    })
  })

  it.each([
    ['https://example.org/ü', 'https://example.org/%C3%BC'],
    [
      'https://example.org/docs?ids[]=a',
      'https://example.org/docs?ids%5B%5D=a',
    ],
    [
      'https://example.org/a|b^c?x={y}&z=%zz#f#g',
      'https://example.org/a%7Cb%5Ec?x=%7By%7D&z=%25zz#f%23g',
    ],
    ['https://[::1]:8080/a%2Fb?c#d', 'https://[::1]:8080/a%2Fb?c#d'],
    ['https://a{b}.example.org/[x]', 'https://a%7Bb%7D.example.org/%5Bx%5D'],
    ['https://a%zz@[::1]/', 'https://a%25zz@[::1]/'],
  ])(
    'writes the page %j of a mutator, which a plugin may give with other characters, as the URI %j',
    (url, uri) => {
      let report = createSurvivors([{}])
      report.mutators[2]!.url = url
      let [rule] = parse(report).runs[0]!.tool.driver.rules

      expect(rule!.helpUri).toBe(uri)
      expect(rule!.help!.text).toBe(`Changes a comparison operator.\n\n${uri}`)
    },
  )

  it('escapes the braces and square brackets of a message, but no backslash, as CodeQL does, so code and test names make no placeholders or links', () => {
    let { test } = createRunReport().mutants[2]!
    let report = createSurvivors([
      {
        before: [String.raw`  return size < limit || fns[0](/a{2}\d/)`],
        after: [String.raw`  return size <= limit || fns[0](/a{2}\d/)`],
        test: { ...test!, name: 'fits {0} sizes' },
      },
    ])
    let [result] = getResults(parse(report))

    expect(result!.message.text).toBe(
      [
        'Mootant: comparison-operator (survived).',
        '',
        String.raw`- return size < limit || fns\[0\](/a{{2}}\d/)`,
        String.raw`+ return size <= limit || fns\[0\](/a{{2}}\d/)`,
        '',
        'Extend: test/cart.test.ts, test/other.test.ts',
        'Covering test: test/cart.test.ts:12 "fits {{0}} sizes"',
        'Re-check: mootant run src --mutant survived0001',
      ].join('\n'),
    )
  })

  it.each([
    ['wide characters that fit', '界'.repeat(600), '界'.repeat(600)],
    ['astral characters', '😀'.repeat(600), `${'😀'.repeat(511)}…`],
    [
      'combining marks',
      `e${ACUTE_ACCENT}`.repeat(1100),
      `${`e${ACUTE_ACCENT}`.repeat(511)}…`,
    ],
  ])(
    'counts the description of a rule in characters with %s, and cuts it between them',
    (_, description, expected) => {
      let report = createSurvivors([{}])
      report.mutators[2]!.description = description
      let [rule] = parse(report).runs[0]!.tool.driver.rules

      expect(rule!.shortDescription!.text).toBe(expected)
      expect(rule!.shortDescription!.text.length).toBeLessThanOrEqual(1024)
    },
  )

  it('matches the prototype of the analysis but for the intended changes', async () => {
    let prototype = JSON.parse(
      await readFile(path.join(FIXTURES, 'prototype.sarif'), 'utf8'),
    ) as SarifLog
    let [expected] = prototype.runs
    let [run] = parse(createPriceReport()).runs
    let titles = [
      ...Array.from({ length: 3 }, () => 'comparison-operator (survived)'),
      'number-literal (no coverage)',
    ]
    let endColumns = [30, 30, 30, 13]

    expect(run!.tool.driver.name).toBe(expected!.tool.driver.name)
    expect(
      run!.tool.driver.rules.map(({ helpUri, id }) => ({ helpUri, id })),
    ).toStrictEqual(expected!.tool.driver.rules)
    expect(run!.results).toStrictEqual(
      expected!.results.map((result, index) => {
        let [, minus, plus, ...notes] = result.message.text.split('\n')
        let { physicalLocation } = result.locations[0]!
        let body = [
          ...[minus, plus].map(line => line!.replace(PROTOTYPE_INDENT, ' ')),
          '',
          ...notes.map(note => note.replace('npx mootant', 'mootant')),
        ].join('\n')
        return {
          ...result,
          locations: [
            {
              physicalLocation: {
                ...physicalLocation,
                region: {
                  ...physicalLocation.region,
                  endLine: physicalLocation.region.startLine,
                  endColumn: endColumns[index],
                },
              },
            },
          ],
          message: {
            text: `Mootant: ${titles[index]}.\n\n${body.replaceAll('{', '{{')}`,
          },
        }
      }),
    )
  })
})
