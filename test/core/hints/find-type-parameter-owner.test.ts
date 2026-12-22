import { describe, expect, it } from 'vitest'

import { findTypeParameterOwner } from '../../../core/hints/find-type-parameter-owner'
import { createInferenceSnippet } from '../../helpers/create-inference-snippet'

/**
 * Finds the owner of the type parameter `T` that the first node named `T` of a
 * type refers to.
 *
 * @param source - Text of the snippet.
 * @param type - Type of the node that refers to `T`.
 * @returns Text of the owner, or null when no owner is found.
 */
function findOwnerText(source: string, type: string): string | null {
  let { inference, find } = createInferenceSnippet(source)
  let owner = findTypeParameterOwner(find('T', type), 'T', inference)
  return owner ? source.slice(owner.start, owner.end) : null
}

describe('findTypeParameterOwner', () => {
  it.each([
    {
      source: 'function f<T>(x: T) {}',
      owner: 'function f<T>(x: T) {}',
      type: 'TSTypeReference',
    },
    {
      source: 'function f<T>() { function g<T>(x: T) {} }',
      owner: 'function g<T>(x: T) {}',
      type: 'TSTypeReference',
    },
    {
      source: 'function f<T>() { function g<U>(x: T) {} }',
      owner: 'function f<T>() { function g<U>(x: T) {} }',
      type: 'TSTypeReference',
    },
    {
      source: 'class A<T> { m(x: T) {} }',
      owner: 'class A<T> { m(x: T) {} }',
      type: 'TSTypeReference',
    },
    {
      source: 'interface A<T> extends T {}',
      owner: 'interface A<T> extends T {}',
      type: 'TSInterfaceHeritage',
    },
    {
      source: 'type A<T> = { x: T }',
      owner: 'type A<T> = { x: T }',
      type: 'TSTypeReference',
    },
    {
      source: 'type F = <T>(x: T) => void',
      owner: '<T>(x: T) => void',
      type: 'TSTypeReference',
    },
  ])('finds the owner of T in $source', ({ source, owner, type }) => {
    expect(findOwnerText(source, type)).toBe(owner)
  })

  it.each([
    'function g<T>() {} let x: T',
    'let x: T; function g<T>() {}',
    'type T = string; let x: T',
    'function f<U>(x: T) {}',
  ])('finds no owner of T in %s', source => {
    expect(findOwnerText(source, 'TSTypeReference')).toBeNull()
  })
})
