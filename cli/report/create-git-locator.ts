import type { SourcePosition } from '../../types/source/source-position'
import type { FileMutants } from '../../types/mutant/file-mutants'

import { getSourcePosition } from '../../core/text/get-source-position'
import { getGitLineStarts } from '../../core/text/get-git-line-starts'
import { getLineStarts } from '../../core/text/get-line-starts'

/**
 * Line terminators of ECMAScript that git does not count: a carriage return
 * without a line feed after it, U+2028 and U+2029.
 */
const UNCOUNTED_BREAK_PATTERN = /\r(?!\n)|[\u{2028}\u{2029}]/u

/**
 * Line starts of a file as reports and git count them.
 */
interface FileLines {
  /**
   * Starts after every line terminator of ECMAScript (`getLineStarts`).
   */
  report: number[]

  /**
   * Starts after line feeds only (`getGitLineStarts`).
   */
  git: number[]
}

/**
 * Prepares to move report positions to the lines git counts, which GitHub
 * shows. Reports end a line at every line terminator of ECMAScript and git only
 * at a line feed, so after a lone carriage return, U+2028 or U+2029 in a file
 * the two count different lines. The lines of a file are counted the first time
 * a position in it is moved.
 *
 * @param files - Mutated files with their text.
 * @returns Function that turns a position in a file, as reports give it, into
 *   the same place on the lines of git; it returns the position as is in a file
 *   that has no such terminator, could not be read or is not listed.
 */
export function createGitLocator(
  files: Pick<FileMutants, 'source' | 'file'>[],
): (file: string, position: SourcePosition) => SourcePosition {
  let sources = new Map(files.map(({ source, file }) => [file, source]))
  let counted = new Map<string, FileLines | null>()
  return (file, position) => {
    let lines = counted.get(file)
    if (lines === undefined) {
      lines = countLines(sources.get(file) ?? null)
      counted.set(file, lines)
    }
    if (lines === null) {
      return position
    }
    return getSourcePosition(
      lines.git,
      lines.report[position.line - 1]! + position.column - 1,
    )
  }
}

/**
 * Counts the lines of a file both ways when they differ.
 *
 * @param source - Text of the file, or null when it could not be read.
 * @returns Line starts of reports and of git, or null when they are the same.
 */
function countLines(source: string | null): FileLines | null {
  if (source === null || !UNCOUNTED_BREAK_PATTERN.test(source)) {
    return null
  }
  return { report: getLineStarts(source), git: getGitLineStarts(source) }
}
