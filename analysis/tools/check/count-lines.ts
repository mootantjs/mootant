import { execFileSync } from 'node:child_process'

/**
 * Reads unique files from an immutable Git snapshot in a single subprocess. The
 * batch protocol counts bytes. In particular, non-ASCII content and a final
 * line without a newline must not move the next record.
 *
 * @param root - Checkout with the required Git objects.
 * @param revision - Full SHA of the source snapshot.
 * @param files - Relative file names with no line breaks.
 * @returns Line counts of existing blobs, omitting missing and non-file paths.
 */
export function countLines(
  root: string,
  revision: string,
  files: Set<string>,
): Map<string, number> {
  execFileSync('git', ['cat-file', '-e', `${revision}^{commit}`], { cwd: root })
  let entries = Array.from(files, file => `${revision}:${file}\n`)
  let data = execFileSync('git', ['cat-file', '--batch'], {
    input: entries.join(''),
    maxBuffer: 64 * 1024 * 1024,
    cwd: root,
  })
  let offset = 0
  let counts = new Map<string, number>()
  for (let file of files) {
    let end = data.indexOf(10, offset)
    let header = data.toString('utf8', offset, end)
    offset = end + 1
    if (header.endsWith(' missing')) {
      continue
    }
    let [, kind, size] = header.split(' ')
    let next = offset + Number(size)
    if (end === -1 || data[next] !== 10) {
      throw new Error(`git cat-file: ${revision}:${file}`)
    }
    if (kind === 'blob') {
      let lines = 0
      for (let position = offset; position < next; position++) {
        if (data[position] === 10) {
          lines += 1
        }
      }
      if (next > offset && data[next - 1] !== 10) {
        lines += 1
      }
      counts.set(file, lines)
    }
    offset = next + 1
  }
  return counts
}
