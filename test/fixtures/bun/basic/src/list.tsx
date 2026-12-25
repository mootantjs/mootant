export type Child = Element | string

export interface Element {
  props: Record<string, unknown> | null
  children: Child[]
  tag: string
}

export function h(
  tag: string,
  props: Record<string, unknown> | null,
  ...children: (Child | Child[])[]
): Element {
  return { children: children.flat(), props, tag }
}

export function render(element: Child): string {
  if (typeof element === 'string') {
    return element
  }
  let inner = element.children.map(render).join('')
  return `<${element.tag}>${inner}</${element.tag}>`
}

export function List({ items }: { items: string[] }): Element {
  return (
    <ul>
      {items.length === 0 ?
        <li>Nothing here</li>
      : items.map(item => <li>{item}</li>)}
    </ul>
  )
}
