import type {
  AssignmentPattern,
  BindingIdentifier,
  ParamPattern,
} from 'oxc-parser'

/**
 * Tells whether a call may leave out the argument of a parameter, or pass
 * `undefined` for it: the parameter has a `?` or a default value.
 *
 * @param parameter - Parameter of a function.
 * @returns Whether the parameter is optional. A rest parameter is not.
 */
export function isOptionalParameter(
  parameter: ParamPattern,
): parameter is AssignmentPattern | BindingIdentifier {
  return (
    parameter.type === 'AssignmentPattern' ||
    (parameter.type === 'Identifier' &&
      (parameter as { optional?: boolean }).optional === true)
  )
}
