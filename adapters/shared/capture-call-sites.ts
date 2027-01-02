/**
 * `Error` and its function used here as this module loads, since a test may
 * replace or remove them.
 */
let errors = Error
let { captureStackTrace } = Error

/**
 * Lists the calls that led to a function that is running, whatever the code of
 * the project made of the settings of `Error`, which stay as they are; where
 * one is an accessor, it is not called.
 *
 * @param callee - Running function.
 * @param limit - How many calls to list at most.
 * @returns Calls, the one of the function first; none when the stack does not
 *   tell, as where a setting is fixed or an accessor.
 */
export function captureCallSites(
  callee: (...parameters: never[]) => unknown,
  limit: number,
): NodeJS.CallSite[] {
  let sites: NodeJS.CallSite[] = []
  let holder = {}
  let restores: (() => void)[] = []
  replace('stackTraceLimit', limit, restores)
  let isReplaced = replace(
    'prepareStackTrace',
    (_: unknown, calls: NodeJS.CallSite[]) => {
      sites = calls
    },
    restores,
  )
  try {
    if (isReplaced) {
      captureStackTrace(holder, callee)
      Reflect.get(holder, 'stack')
    }
  } catch {
    /**
     * The handler of what a test put in place of `Error` threw, so the stack
     * does not tell.
     */
  }
  for (let restore of restores) {
    restore()
  }
  return sites
}

/**
 * Replaces a property of `Error` that holds a value, by assignment, which Bun
 * needs to see it.
 *
 * @param name - Name of the property.
 * @param value - Value to give it.
 * @param restores - Gets a function that puts back what was there.
 * @returns Whether the property took the value; false for an accessor.
 */
function replace(
  name: string,
  value: unknown,
  restores: (() => void)[],
): boolean {
  let before = Reflect.getOwnPropertyDescriptor(errors, name)
  if (before !== undefined && before.writable !== true) {
    return false
  }
  restores.push(() => {
    if (before === undefined) {
      Reflect.deleteProperty(errors, name)
    } else {
      Reflect.set(errors, name, before.value)
    }
  })
  return Reflect.set(errors, name, value)
}
