export function quit(code: number): void {
  if (code > 0) {
    process.exit(code)
  }
}
