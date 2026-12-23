/**
 * Value of the `nullishSwap` option of logical-operator and
 * assignment-operator.
 */
export type NullishSwapMode = (typeof NULLISH_SWAP_MODES)[number]

/**
 * Every value of the `nullishSwap` option.
 */
export const NULLISH_SWAP_MODES = ['distinguishing', 'always'] as const
