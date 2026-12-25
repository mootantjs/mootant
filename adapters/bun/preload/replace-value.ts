/**
 * Functions of `Reflect` as this module loads, since a test may replace them.
 */
let { defineProperty, set } = Reflect

/**
 * `Object.hasOwn` as this module loads.
 */
let { hasOwn } = Object

/**
 * Puts a value in the place of a function or class that an object holds, so
 * that code can read and change it as before. An accessor, as Bun makes the
 * globals of a simulated browser, takes it through its setter. For an inherited
 * one the object gets one of its own, which leaves other heirs alone.
 *
 * @param target - Object that holds it.
 * @param name - Key in the object.
 * @param value - What takes its place.
 */
export function replaceValue(
  target: object,
  name: string,
  value: unknown,
): void {
  if (!hasOwn(target, name) || !set(target, name, value)) {
    defineProperty(target, name, { configurable: true, writable: true, value })
  }
}
