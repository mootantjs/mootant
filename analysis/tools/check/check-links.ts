import path from 'node:path'

import type { Document } from './read-markdown.ts'

/**
 * Checks local destinations of links, images and reference definitions. A
 * directory is available only when it contains a file in the repository.
 *
 * @param document - Markdown file containing the links.
 * @param paths - Tracked files and their parent directories.
 * @param errors - Diagnostics collected across the analysis.
 * @returns Number of relative destinations checked.
 */
export function checkLinks(
  document: Document,
  paths: Set<string>,
  errors: string[],
): number {
  let links = 0
  let pattern =
    /(?:\]\(\s*|^ {0,3}\[[^\]]+\]:\s*)(?:<([^>]+)>|((?:[^()\s]|\([^)]*\))+))/gu
  for (let [index, line] of document.prose.entries()) {
    for (let [, quoted, plain] of line.matchAll(pattern)) {
      let raw = quoted ?? plain!
      let target = raw.split(/[?#]/u)[0]!
      if (!target || /^(?:[a-z][a-z\d+.-]*:|\/\/)/iu.test(target)) {
        continue
      }
      links += 1
      let location = `${document.name}:${index + 1}`
      let name: string
      try {
        name = decodeURIComponent(target)
      } catch {
        errors.push(`${location} неверное кодирование ссылки ${raw}`)
        continue
      }
      let relative =
        name.startsWith('/') ?
          path.posix.normalize(name.slice(1))
        : path.posix.join(path.posix.dirname(document.name), name)
      if (!paths.has(relative.replace(/\/$/u, ''))) {
        errors.push(
          `${location} ссылка ${raw} ведёт к отсутствующему ${relative}`,
        )
      }
    }
  }
  return links
}
