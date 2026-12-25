import data from './table.json' with { type: 'json' }

export function* rows() {
  for (let [name, size] of Object.entries(data)) {
    if (size > 0) {
      yield `${name}: ${size}`
    }
  }
}

export default class Table {
  #title

  constructor(title) {
    this.#title = title ?? 'Table'
  }

  get text() {
    return [this.#title, ...rows()].join('\n')
  }
}
