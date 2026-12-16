/**
 * Tells whether a process group has a process left. A group that cannot be
 * looked at counts as one with processes left, and so does any group on
 * Windows, which has no process groups.
 *
 * @param pid - Process id of the leader of the group.
 * @returns Whether a process of the group is left.
 */
export function isGroupAlive(pid: number): boolean {
  if (process.platform === 'win32') {
    return true
  }
  try {
    process.kill(-pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== 'ESRCH'
  }
}
