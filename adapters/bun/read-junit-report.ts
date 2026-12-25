import type { BunCase } from './types/bun-case'

import { getErrorMessage } from '../shared/get-error-message'

/**
 * Last words of a whole report.
 */
const END = '</testsuites>'

/**
 * A tag with its attributes and the text after it. Bun escapes the quotes and
 * angle brackets of names and messages, so none of them ends a value early.
 */
const TAG =
  /<(?<close>\/?)(?<name>\w+)(?<attributes>(?:\s+[\w-]+="[^"]*")*)\s*\/?>(?<text>[^<]*)/gu

/**
 * A character that Bun writes as an entity.
 */
const ENTITY = /&(?:#(?<code>\d+)|(?<name>\w+));/gu

/**
 * Characters by the names of their entities.
 */
const ENTITIES: Record<string, string> = {
  quot: '"',
  apos: "'",
  amp: '&',
  lt: '<',
  gt: '>',
}

/**
 * Reads the JUnit report of a run. Each test file is a suite, also one without
 * a test, with the suites of its `describe` blocks in it, and those with its
 * cases, in the order the tests ended. A case without an element of its own
 * passed; earlier attempts of a retried test have elements of other names and
 * do not count.
 *
 * @param report - Text of the report.
 * @returns The cases of each test file, in the order the files ran, or null
 *   when the report does not go to its end.
 */
export function readJunitReport(report: string): BunCase[][] | null {
  if (!report.trimEnd().endsWith(END)) {
    return null
  }
  let files: BunCase[][] = []
  let suites: string[] = []
  for (let { groups } of report.matchAll(TAG)) {
    let { attributes = '', close, name, text } = groups!
    let cases = files.at(-1)!
    switch (`${close}${name}`) {
      case '/testsuite': {
        suites.pop()
        break
      }
      case 'testsuite': {
        if (suites.length === 0) {
          files.push([])
        }
        suites.push(readAttribute(attributes, 'name')!)
        break
      }
      case 'testcase': {
        let title = readAttribute(attributes, 'name')!
        let line = readAttribute(attributes, 'line')
        cases.push({
          duration: Number(readAttribute(attributes, 'time')) * 1000,
          name: [...suites.slice(1), title].join(' > '),
          line: line === null ? null : Number(line),
          outcome: 'passed',
          timedOut: false,
          message: null,
          title,
        })
        break
      }
      case 'skipped': {
        cases.at(-1)!.outcome = 'skipped'
        break
      }
      case 'failure': {
        let type = readAttribute(attributes, 'type')!
        let message = readAttribute(attributes, 'message')
        Object.assign(cases.at(-1)!, {
          /**
           * Bun gives no stack only for a failure of its own.
           */
          timedOut:
            type === 'TimeoutError' &&
            message === 'test timed out' &&
            text!.trim() === '',
          message: getErrorMessage({ name: type, message }),
          outcome: 'failed',
        })
        break
      }
    }
  }
  return files
}

/**
 * Reads the value of an attribute.
 *
 * @param attributes - What stands between the name of a tag and its end, each
 *   attribute after a space.
 * @param name - Which one, such as `time`.
 * @returns The value, or null when the tag does not have it.
 */
function readAttribute(attributes: string, name: string): string | null {
  let start = attributes.indexOf(` ${name}="`)
  if (start === -1) {
    return null
  }
  let from = start + name.length + 3
  return attributes
    .slice(from, attributes.indexOf('"', from))
    .replaceAll(ENTITY, (...match) => {
      let { name: entity, code } = match.at(-1) as Record<string, string>
      return code === undefined ?
          ENTITIES[entity!]!
        : String.fromCodePoint(Number(code))
    })
}
