import type { Node } from 'oxc-parser'

import { visitorKeys } from 'oxc-parser'

import type { NodeSlot } from '../../types/syntax/node-slot'

import { isNode } from './is-node'

/**
 * Node waiting on the walk stack, with the slot it was found in.
 */
interface PendingNode {
  /**
   * Raw slot of the node.
   */
  slot: NodeSlot

  /**
   * Node to visit.
   */
  node: Node
}

/**
 * Visits a node and its descendants in pre-order, children in `visitorKeys`
 * order and array order. The walk keeps an explicit stack instead of recursing,
 * so deep trees cannot overflow the call stack; children go on it last first,
 * as the last one pushed is visited next.
 *
 * @param root - Node to start from; its slot has no parent.
 * @param enter - Called for every visited node with its raw slot, whose parent
 *   may be a ParenthesizedExpression; returning false skips the children.
 */
export function walkTree(
  root: Node,
  enter: (node: Node, slot: NodeSlot) => boolean,
): void {
  let stack: PendingNode[] = [
    { slot: { parent: null, index: null, key: null }, node: root },
  ]
  let pending = stack.pop()
  while (pending) {
    let { node, slot } = pending
    if (enter(node, slot)) {
      let keys = visitorKeys[node.type] ?? []
      for (let position = keys.length - 1; position >= 0; position -= 1) {
        let key = keys[position]!
        let value: unknown = Reflect.get(node, key)
        if (Array.isArray(value)) {
          let list: unknown[] = value
          for (let index = list.length - 1; index >= 0; index -= 1) {
            let child = list[index]
            if (isNode(child)) {
              stack.push({ slot: { parent: node, index, key }, node: child })
            }
          }
        } else if (isNode(value)) {
          stack.push({ slot: { parent: node, index: null, key }, node: value })
        }
      }
    }
    pending = stack.pop()
  }
}
