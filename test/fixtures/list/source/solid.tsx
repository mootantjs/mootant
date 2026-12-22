// Solid writes quoted values, child elements and constants in braces into templates, so changes there are skipped.
import { createSignal } from 'solid-js'

export function Counter(props: { label: string }) {
  let [count, setCount] = createSignal(0)
  return (
    <div role="group" aria-label={props.label}>
      <button type="button" onClick={() => setCount(count() + 1)}>
        Add
      </button>{' '}
      <output>{count()}</output>
    </div>
  )
}
