import type { Document } from './read-markdown.ts'

/**
 * A file citation in the analysis and its inclusive, one-based line range.
 */
export interface Citation {
  location: string
  target: string
  first: number
  last: number
  file: string
}

/**
 * Extracts source citations from prose, inline code and tables. File names must
 * contain a slash or a dot, which keeps clock times and CLI flags out. Explicit
 * delimiters keep URL paths out, including registry queries with date ranges.
 *
 * @param document - One Markdown file.
 * @returns Citations, including repeated mentions with their own locations.
 */
export function sourceReferences(document: Document): Citation[] {
  let citations: Citation[] = []
  let pattern =
    /(?:^|[\s`'"(<[|])((?:[\w.@+-]+\/)*[\w.@+-]+):(\d+)(?:[ \t]*(?:[-–—…]|\.{2,3})[ \t]*L?(\d+))?(?![\w])/gu
  for (let [index, line] of document.prose.entries()) {
    // In captured GitHub reports the covering tests belong to the fixture.
    let text = line
    if (document.name.startsWith('analysis/data/')) {
      text = line
        .replaceAll(/<code>.*?<\/code>/gu, '')
        .replace(/^- Covering test: .*/u, '')
    }
    for (let [, file, first, last] of text.matchAll(pattern)) {
      if (!file || !/[./]/u.test(file)) {
        continue
      }
      citations.push({
        location: `${document.name}:${index + 1}`,
        target: `${file}:${first}${last ? `–${last}` : ''}`,
        last: Number(last ?? first),
        first: Number(first),
        file: file.replace(/^\.\//u, ''),
      })
    }
  }
  return citations
}
