// A unit stopped past its time limit leaves its lock behind, which fails every
// unit after it, so a machine that is slow for a moment gets more time.
export default {
  run: {
    timeout: { constant: 10_000 },
  },
}
