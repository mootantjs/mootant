// Ends the test process at once, as a crash or an outside kill would.
export function stop() {
  process.kill(process.pid, 'SIGKILL')
}
