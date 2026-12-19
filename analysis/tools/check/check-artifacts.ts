import type { Document } from './read-markdown.ts'

/**
 * Checks literal analysis paths of git show and git archive in a prompt. No
 * command from the text is executed. A subsequent fetch replaces FETCH_HEAD.
 *
 * @param document - Prompt including shell examples.
 * @param paths - Available files and directories of the analysis.
 * @param errors - Collected diagnostics.
 * @returns Number of referenced analysis artifacts.
 */
export function checkArtifacts(
  document: Document,
  paths: Set<string>,
  errors: string[],
): number {
  let commands = /\bgit\s+(fetch|show|archive)\s+([^|;&`>]+)/gu
  let fetched = false
  let artifacts = 0
  let continuation = ''
  for (let [index, text] of document.lines.entries()) {
    let line = continuation + text
    if (line.endsWith('\\')) {
      continuation = line.slice(0, -1)
      continue
    }
    continuation = ''
    let location = `${document.name}:${index + 1}`
    for (let [, command, args] of line.matchAll(commands)) {
      if (command === 'fetch') {
        fetched = /\banalysis\/2026-12(?=$|[\s'"])/u.test(args!)
        continue
      }
      let pattern =
        command === 'show' ?
          /:(analysis\/[^\s"']+)/gu
        : /(?:^|[\s"'])(analysis\/(?!2026-12\b)[^\s"']+)/gu
      for (let [, artifact] of args!.matchAll(pattern)) {
        artifacts += 1
        if (args!.includes('FETCH_HEAD') && !fetched) {
          errors.push(
            `${location} перед ${artifact} нет fetch analysis/2026-12`,
          )
        }
        if (!paths.has(artifact!.replace(/\/$/u, ''))) {
          errors.push(
            `${location} отсутствует материал git ${command} ${artifact}`,
          )
        }
      }
    }
  }
  return artifacts
}
