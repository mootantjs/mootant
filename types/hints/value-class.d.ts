/**
 * Global class that the type hints tell from other objects. `Error` is not one
 * of them: a plain object with a `name` and a `message` fits that annotation
 * too, while a stand-in for the others needs all their methods.
 */
export type ValueClass = 'Date' | 'Map' | 'Set'
