import { replaceValue } from './replace-value'

/**
 * `Reflect.construct` as this module loads, since a test may replace it.
 */
let { construct: build } = Reflect

/**
 * Puts a proxy in the place of a class, so that `instanceof`, its static
 * members, the classes made from it and the `constructor` of its instances stay
 * as they are.
 *
 * @param target - Object with the class.
 * @param names - Keys of the class in the object.
 * @param construct - Makes an instance; it gets a function that calls the
 *   constructor, and the arguments.
 */
export function replaceClass(
  target: object,
  names: readonly [string, ...string[]],
  construct: (
    make: (...parameters: unknown[]) => object,
    parameters: unknown[],
  ) => object,
): void {
  let original = Reflect.get(target, names[0]) as new () => object
  let value = new Proxy(original, {
    construct: (_original, parameters: unknown[], self) =>
      construct(
        (...given) => build(original, given, self) as object,
        parameters,
      ),
  })
  for (let name of names) {
    replaceValue(target, name, value)
  }
  replaceValue(original.prototype as object, 'constructor', value)
}
