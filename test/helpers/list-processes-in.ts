import { readlinkSync, readdirSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import path from 'node:path'

/**
 * Name of a process directory in `/proc`.
 */
const PROCESS_DIRECTORY = /^\d+$/u

/**
 * Lists the processes of the system whose working directory lies in a
 * directory: through `/proc` on Linux and through `lsof` elsewhere. Processes
 * this user may not look at are left out.
 *
 * @param directory - Real path of the directory.
 * @returns Ids of the processes.
 */
export function listProcessesIn(directory: string): number[] {
  if (process.platform === 'linux') {
    return readdirSync('/proc')
      .filter(name => PROCESS_DIRECTORY.test(name))
      .filter(name => {
        try {
          return isInside(readlinkSync(`/proc/${name}/cwd`), directory)
        } catch {
          return false
        }
      })
      .map(Number)
  }
  let found: number[] = []
  let pid = 0
  let { stdout } = spawnSync('lsof', ['-d', 'cwd', '-Fpn'], {
    encoding: 'utf8',
  })
  for (let line of stdout.split('\n')) {
    if (line.startsWith('p')) {
      pid = Number(line.slice(1))
    } else if (line.startsWith('n') && isInside(line.slice(1), directory)) {
      found.push(pid)
    }
  }
  return found
}

/**
 * Tells whether a path is a directory or lies in it.
 *
 * @param file - Path to check.
 * @param directory - Real path of the directory.
 * @returns True when the path is the directory or inside it.
 */
function isInside(file: string, directory: string): boolean {
  return file === directory || file.startsWith(`${directory}${path.sep}`)
}
