import { spawnSync } from 'node:child_process'
import path from 'node:path'

/**
 * Stops a test process and every process it started with `SIGKILL`: the process
 * group it leads, as test processes start detached, so servers and workers the
 * tests started stop too. Where process groups cannot be signalled, the process
 * alone. A group that is gone is left alone. On Windows, which has no process
 * groups, `taskkill` stops the process with its tree, so the process must still
 * run (`stopGroupLeftovers`).
 *
 * @param pid - Process id of the test process, the leader of its group.
 */
export function stopProcessGroup(pid: number): void {
  if (process.platform === 'win32') {
    stopProcessTree(pid)
    return
  }
  try {
    process.kill(-pid, 'SIGKILL')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ESRCH') {
      try {
        process.kill(pid, 'SIGKILL')
      } catch {}
    }
  }
}

/**
 * Stops a process with the processes it started, theirs too, by `taskkill /T
 * /F` from the system folder, as `PATH` may lack it, and waits for it. What
 * `taskkill` answers is not read, as its words depend on the language of the
 * system; only when it cannot start does `SIGKILL` stop the process alone.
 *
 * @param pid - Process id of the process.
 */
function stopProcessTree(pid: number): void {
  let { error } = spawnSync(
    path.win32.join(
      process.env['SystemRoot'] ?? 'C:\\Windows',
      'System32',
      'taskkill.exe',
    ),
    ['/T', '/F', '/PID', String(pid)],
    { windowsHide: true, stdio: 'ignore' },
  )
  if (error !== undefined) {
    try {
      process.kill(pid, 'SIGKILL')
    } catch {}
  }
}
