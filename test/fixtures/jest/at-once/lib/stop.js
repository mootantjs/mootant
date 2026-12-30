// Ends the test process at once, as a crash would.
exports.stop = () => {
  process.kill(process.pid, 'SIGKILL')
}
