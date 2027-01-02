import { captureCallSites } from './capture-call-sites'

/**
 * Tells whether the function that calls this one, such as a trap of a proxy,
 * was called by the built-in `Object.keys` itself, of any realm. A proxy gets
 * the same reads from `Object.keys` as from `Object.getOwnPropertyDescriptors`,
 * which returns the values too, so only the stack tells them apart. Engines
 * name a built-in function there and give it no line, or mark it as native, as
 * Bun does.
 *
 * @returns Whether `Object.keys` made the call; false when the stack does not
 *   tell, as where `Error` is frozen.
 */
export function isCalledByObjectKeys(): boolean {
  let [, site] = captureCallSites(isCalledByObjectKeys, 2)
  return (
    site?.getFunctionName() === 'keys' &&
    (site.isNative() || site.getLineNumber() === null)
  )
}
