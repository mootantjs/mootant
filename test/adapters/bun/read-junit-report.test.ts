import { describe, expect, it } from 'vitest'

import { readJunitReport } from '../../../adapters/bun/read-junit-report'

/**
 * What a test left in the reports below.
 */
type Entry = [string, 'skipped' | 'failed' | 'passed', string | null]

/**
 * Wraps suites as Bun wraps those of a file.
 *
 * @param lines - Lines between the tags of the file.
 * @returns A whole report of `a.test.ts`.
 */
function wrap(...lines: string[]): string {
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<testsuites name="bun test" tests="5" assertions="0" failures="4" skipped="0" time="0.04604">',
    '  <testsuite name="a.test.ts" file="a.test.ts" tests="5" assertions="0" failures="4" skipped="0" time="0.028963" hostname="host.local" timestamp="2026-12-24T07:42:35.776Z">',
    ...lines,
    '  </testsuite>',
    '</testsuites>',
    '',
  ].join('\n')
}

/**
 * Reads the cases of a report.
 *
 * @param lines - Lines between the tags of the file.
 * @returns Name, outcome and message of each case.
 */
function read(...lines: string[]): Entry[] {
  let [cases] = readJunitReport(wrap(...lines))!
  return cases!.map(entry => [entry.name, entry.outcome, entry.message])
}

describe('readJunitReport', () => {
  it('reads each case with its suites, line and time, in the order of the report', () => {
    let report = wrap(
      '    <testcase name="first" classname="" time="0.000002" file="a.test.ts" line="3" assertions="0" />',
      '    <testsuite name="outer" file="a.test.ts" line="4" tests="2" assertions="1" failures="0" skipped="0" time="0.002" hostname="host.local" timestamp="2026-12-24T07:30:00.037Z">',
      '      <testsuite name="inner" file="a.test.ts" line="5" tests="1" assertions="1" failures="0" skipped="0" time="0.002" hostname="host.local" timestamp="2026-12-24T07:30:00.037Z">',
      '        <testcase name="nested" classname="inner &gt; outer" time="0.25" file="a.test.ts" line="6" assertions="0" />',
      '      </testsuite>',
      '      <testcase name="next" classname="outer" time="0.0015" file="a.test.ts" line="8" assertions="1" />',
      '    </testsuite>',
      '    <testcase name="last" classname="" time="0" file="a.test.ts" assertions="0" />',
    )

    expect(readJunitReport(report)).toStrictEqual([
      [
        {
          outcome: 'passed',
          timedOut: false,
          duration: 0.002,
          title: 'first',
          message: null,
          name: 'first',
          line: 3,
        },
        {
          name: 'outer > inner > nested',
          outcome: 'passed',
          timedOut: false,
          title: 'nested',
          duration: 250,
          message: null,
          line: 6,
        },
        {
          name: 'outer > next',
          outcome: 'passed',
          timedOut: false,
          title: 'next',
          duration: 1.5,
          message: null,
          line: 8,
        },
        {
          outcome: 'passed',
          timedOut: false,
          title: 'last',
          message: null,
          name: 'last',
          duration: 0,
          line: null,
        },
      ],
    ])
  })

  it('gives each test file the cases of its own, also one without a test', () => {
    let files = readJunitReport(
      [
        '<testsuites name="bun test">',
        '  <testsuite name="b.test.ts" file="b.test.ts">',
        '    <testsuite name="outer" file="b.test.ts" line="4">',
        '      <testcase name="x" time="0" line="5" />',
        '    </testsuite>',
        '    <testcase name="y" time="0" line="6" />',
        '  </testsuite>',
        '  <testsuite name="empty.test.ts" file="empty.test.ts">',
        '  </testsuite>',
        '  <testsuite name="a.test.ts" file="a.test.ts">',
        '    <testcase name="z" time="0" line="5" />',
        '  </testsuite>',
        '</testsuites>',
      ].join('\n'),
    )

    expect(files!.map(cases => cases.map(entry => entry.name))).toStrictEqual([
      ['outer > x', 'y'],
      [],
      ['z'],
    ])
  })

  it('takes the first line of what failed a test, not what failed its earlier attempts', () => {
    expect(
      read(
        '    <testcase name="passed at last" classname="" time="0" file="a.test.ts" line="3" assertions="0">',
        '      <flakyFailure type="Error" message="attempt 1">Error: attempt 1&#10;      at a.test.ts:3:97&#10;</flakyFailure>',
        '      <flakyFailure type="Error" message="attempt 2">Error: attempt 2&#10;      at a.test.ts:3:97&#10;</flakyFailure>',
        '    </testcase>',
        '    <testcase name="failed again" classname="" time="0.000017" file="a.test.ts" line="4" assertions="0">',
        '      <failure type="AssertionError" message="expect(received).toBe(expected)&#10;&#10;Expected: 2">AssertionError: &#10;      at a.test.ts:4:59&#10;</failure>',
        '      <rerunFailure type="Error" message="again">Error: again&#10;      at a.test.ts:4:59&#10;</rerunFailure>',
        '    </testcase>',
        '    <testcase name="stray" classname="" time="0.001433" file="a.test.ts" line="9" assertions="0">',
        '      <failure type="Error" message="from a timer" uncaught="true">Error: from a timer&#10;      at a.test.ts:9:74&#10;</failure>',
        '    </testcase>',
        '    <testcase name="without a message" classname="" time="0.001433" file="a.test.ts" line="9" assertions="0">',
        '      <failure type="TypeError" />',
        '    </testcase>',
      ),
    ).toStrictEqual([
      ['passed at last', 'passed', null],
      ['failed again', 'failed', 'expect(received).toBe(expected)'],
      ['stray', 'failed', 'from a timer'],
      ['without a message', 'failed', 'TypeError'],
    ])
  })

  it('reads a skipped test and one that is still to write as skipped', () => {
    expect(
      read(
        '    <testcase name="todo" classname="" time="0" file="a.test.ts" line="12" assertions="0">',
        '      <skipped message="TODO" />',
        '    </testcase>',
        '    <testcase name="skipped" classname="" time="0" file="a.test.ts" line="13" assertions="0">',
        '      <skipped />',
        '    </testcase>',
      ),
    ).toStrictEqual([
      ['todo', 'skipped', null],
      ['skipped', 'skipped', null],
    ])
  })

  it('tells a test that ran out of its time from an error with the same name and message', () => {
    let report = wrap(
      '    <testcase name="limit" classname="" time="0.011037" file="a.test.ts" line="16" assertions="0">',
      '      <failure type="TimeoutError" message="test timed out" />',
      '    </testcase>',
      '    <testcase name="own error" classname="" time="0.000137" file="a.test.ts" line="17" assertions="0">',
      '      <failure type="TimeoutError" message="test timed out">TimeoutError: test timed out&#10;      at a.test.ts:17:101&#10;</failure>',
      '    </testcase>',
      '    <testcase name="signal" classname="" time="0.000137" file="a.test.ts" line="17" assertions="0">',
      '      <failure type="TimeoutError" message="The operation timed out." />',
      '    </testcase>',
      '    <testcase name="assertion" classname="" time="0.000137" file="a.test.ts" line="17" assertions="0">',
      '      <failure type="Error" message="test timed out" />',
      '    </testcase>',
    )

    let [cases] = readJunitReport(report)!

    expect(cases!.map(entry => entry.timedOut)).toStrictEqual([
      true,
      false,
      false,
      false,
    ])
  })

  it('reads the characters that Bun escapes, also where a name looks like a tag', () => {
    expect(
      read(
        '    <testsuite name="a &gt; b" file="a.test.ts" line="4" tests="3" assertions="0" failures="1" skipped="0" time="0" hostname="host.local" timestamp="2026-12-24T07:30:00.037Z">',
        '      <testcase name="&lt;/testsuites&gt; &quot;&amp;amp;&quot; &apos;x&apos;" classname="a &gt; b" time="0" file="a.test.ts" line="6" assertions="0" />',
        '      <testcase name="tab&#9;line&#10;return&#13;" classname="a &gt; b" time="0" file="a.test.ts" line="7" assertions="0" />',
        '      <testcase name="" classname="a &gt; b" time="0" file="a.test.ts" line="7" assertions="0">',
        '        <failure type="Error" message="&lt;skipped /&gt;">Error: &lt;skipped /&gt;&#10;</failure>',
        '      </testcase>',
        '    </testsuite>',
      ),
    ).toStrictEqual([
      [`a > b > </testsuites> "&amp;" 'x'`, 'passed', null],
      ['a > b > tab\tline\nreturn\r', 'passed', null],
      ['a > b > ', 'failed', '<skipped />'],
    ])
  })

  it('reads a report without a file', () => {
    expect(
      readJunitReport(
        '<?xml version="1.0" encoding="UTF-8"?>\n<testsuites name="bun test" tests="0" assertions="0" failures="0" skipped="0" time="0.01">\n</testsuites>',
      ),
    ).toStrictEqual([])
  })

  it.each([
    '',
    '<?xml version="1.0" encoding="UTF-8"?>\n<testsuites name="bun test"',
    wrap(
      '    <testcase name="a" classname="" time="0" file="a.test.ts" line="3" assertions="0" />',
    ).slice(0, -20),
  ])('gives nothing for a report that is not whole: %j', report => {
    expect(readJunitReport(report)).toBeNull()
  })
})
