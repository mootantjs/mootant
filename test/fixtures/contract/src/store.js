export function openStore(kind) {
  if (kind !== 'memory') {
    throw new Error(`No store of kind ${kind}`)
  }
  return new Map()
}
