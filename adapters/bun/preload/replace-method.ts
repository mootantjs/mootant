import { replaceValue } from './replace-value'

/**
 * Any function, as a proxy of it calls it.
 */
type Callable = (...parameters: unknown[]) => unknown

/**
 * Functions of `Reflect` as this module loads, since a test may replace them.
 */
let { apply, get } = Reflect

/**
 * Puts a proxy in the place of a method, so it keeps its name and everything
 * else that code can read of it.
 *
 * @param target - Object with the method, its own or an inherited one.
 * @param name - Key of the method in the object.
 * @param call - Makes the call; it gets the method, bound to what it is called
 *   on, the arguments, and what it is called on.
 */
export function replaceMethod(
  target: object,
  name: string,
  call: (method: Callable, parameters: unknown[], self: unknown) => unknown,
): void {
  replaceValue(
    target,
    name,
    new Proxy(get(target, name) as Callable, {
      apply: (method, self, parameters: unknown[]) =>
        call((...given) => apply(method, self, given), parameters, self),
    }),
  )
}
