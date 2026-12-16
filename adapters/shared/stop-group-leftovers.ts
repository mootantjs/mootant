import { stopProcessGroup } from './stop-process-group'

/**
 * Stops what is left of the process group of a test process that exited: the
 * processes its tests started and that outlived it (`stopProcessGroup`). Not on
 * Windows: there `taskkill` finds what a process started only while it runs,
 * and the id of one that exited may already belong to another process, whose
 * tree it would stop. So on Windows what a test process left running stays.
 *
 * @param pid - Process id of the test process, the leader of its group, which
 *   exited.
 */
export function stopGroupLeftovers(pid: number): void {
  if (process.platform !== 'win32') {
    stopProcessGroup(pid)
  }
}
