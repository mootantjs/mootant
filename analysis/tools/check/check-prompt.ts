import path from 'node:path'

import type { Document } from './read-markdown.ts'

/**
 * Checks the prompt ID, metadata and required non-empty sections in template
 * order. The common template supplies the names, the assignment the scales.
 *
 * @param prompt - One implementation brief.
 * @param template - Shared prompt template.
 * @param errors - Collected diagnostics.
 */
export function checkPrompt(
  prompt: Document,
  template: Document,
  errors: string[],
): void {
  let { name, prose } = prompt
  let id = path.basename(name, '.md')
  if (
    !/^(?:BUG-\d{3,}|(?:ARCH|TEST|DOCS|PERF|FEAT|SKILL|REL)-\d{2})$/u.test(id)
  ) {
    errors.push(`${name}:1 неверный ID ${id}`)
  }
  let title = `# ${id} — `
  if (!prose[0]?.startsWith(title) || !prose[0].slice(title.length).trim()) {
    errors.push(`${name}:1 нужен заголовок ${title}Название`)
  }
  let severity = /^(?:critical|high|medium|low)$/u
  let scales = new Map([
    ['Приоритет', severity],
    ['Риск для вердиктов', severity],
    ['Трудоёмкость', /^(?:S|M|L|XL)$/u],
    [
      'Тип',
      /^(?:реализация|решение автора|прототип с критерием «делать \/ не делать»)$/u,
    ],
    ['Источник', /\]\([^)]+\).*analysis\/2026-12/u],
  ])
  let headerEnd = prose.findIndex(line => line.startsWith('## '))
  let metadata = prose.slice(0, headerEnd < 0 ? prose.length : headerEnd)
  let previous = 0
  for (let row of template.prose.filter(line => line.startsWith('> '))) {
    let label = row.slice(2).split(' — ')[0]!
    let prefix = `> ${label} — `
    let index = metadata.findIndex(line => line.startsWith(prefix))
    let value = metadata[index]?.slice(prefix.length).trim()
    if (!value || value === '…' || scales.get(label)?.test(value) === false) {
      errors.push(
        `${name}:${Math.max(1, index + 1)} пропущено или неверно поле «${label}»`,
      )
    } else if (
      index <= previous ||
      metadata.slice(index + 1).some(line => line.startsWith(prefix))
    ) {
      errors.push(
        `${name}:${index + 1} нарушен порядок или повтор поля «${label}»`,
      )
    }
    previous = index
  }
  previous = 0
  for (let titleLine of template.prose.filter(line => line.startsWith('## '))) {
    let index = prose.indexOf(titleLine)
    if (index === -1) {
      errors.push(`${name}:1 отсутствует раздел ${titleLine}`)
      continue
    }
    if (index <= previous || prose.lastIndexOf(titleLine) !== index) {
      errors.push(
        `${name}:${index + 1} нарушен порядок или повтор ${titleLine}`,
      )
    }
    previous = index
    let end = prose.findIndex(
      (line, number) => number > index && line.startsWith('## '),
    )
    let body = prompt.lines
      .slice(index + 1, end < 0 ? prose.length : end)
      .join('\n')
    if (!body.trim()) {
      errors.push(`${name}:${index + 1} пустой раздел ${titleLine}`)
    }
    if (
      titleLine === '## Критерий готовности' &&
      !/\bpnpm test\b/u.test(body)
    ) {
      errors.push(
        `${name}:${index + 1} в критерии готовности отсутствует pnpm test`,
      )
    }
  }
  if (
    id.startsWith('DOCS-') &&
    !prompt.lines.some(line => line.includes('mootantjs/website'))
  ) {
    errors.push(`${name}:1 для DOCS укажи mootantjs/website`)
  }
}
