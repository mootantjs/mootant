import { readFileSync } from 'node:fs'
import path from 'node:path'

/**
 * Markdown with a second, line-preserving view outside fenced examples.
 */
export interface Document {
  prose: string[]
  lines: string[]
  name: string
}

/**
 * Reads a report without losing line numbers when a shell example contains
 * headings or link-like expressions.
 *
 * @param root - Checkout containing the analysis.
 * @param name - Repository-relative file name.
 * @returns Raw lines and Markdown outside fenced blocks.
 */
export function readMarkdown(root: string, name: string): Document {
  let lines = readFileSync(path.join(root, name), 'utf8').split(/\r?\n/u)
  let fence = ''
  let prose = lines.map(line => {
    let marker = /^ {0,3}(`{3,}|~{3,})/u.exec(line)?.[1]
    if (fence) {
      if (marker?.startsWith(fence) && line.trim() === marker) {
        fence = ''
      }
      return ''
    }
    if (marker) {
      fence = marker
      return ''
    }
    return line
  })
  return { prose, lines, name }
}
