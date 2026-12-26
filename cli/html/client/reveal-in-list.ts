/**
 * Scrolls a list to bring one of its items to the middle, only when no part of
 * the item is in view, so an item the user can see and click never moves. The
 * page around the list keeps its scroll, unlike with `scrollIntoView`.
 *
 * @param list - Element that scrolls.
 * @param item - Element inside the list to show.
 */
export function revealInList(list: Element, item: Element): void {
  let view = list.getBoundingClientRect()
  let row = item.getBoundingClientRect()
  if (row.bottom <= view.top || row.top >= view.bottom) {
    list.scrollTop += row.top - view.top - (view.height - row.height) / 2
  }
}
