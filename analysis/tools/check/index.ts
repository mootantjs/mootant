import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { parseArgs } from 'node:util'
import path from 'node:path'

import { sourceReferences } from './source-references.ts'
import { checkArtifacts } from './check-artifacts.ts'
import { readMarkdown } from './read-markdown.ts'
import { checkPrompt } from './check-prompt.ts'
import { checkLinks } from './check-links.ts'
import { countLines } from './count-lines.ts'

let { values } = parseArgs({
  options: {
    committed: { type: 'boolean' },
    website: { type: 'string' },
  },
})
let root = path.resolve(import.meta.dirname, '../../..')
let website = path.resolve(values.website ?? path.join(root, '../website'))
let mainSha = '219ac2d3c560f8e768cada9262455506baf9ded0'
let websiteSha = 'b85def1dddaaab90d61013bb5b148f882faf1905'
let errors: string[] = []
let gitOptions = { cwd: root, encoding: 'utf8' } as const
if (values.committed) {
  let status = execFileSync(
    'git',
    ['status', '--porcelain', '--untracked-files=all', '--', 'analysis'],
    gitOptions,
  )
  if (status) {
    errors.push(`analysis/ отличается от HEAD\n${status.trimEnd()}`)
  }
}
let listed = execFileSync(
  'git',
  ['ls-files', '-z', '--cached', '--others', '--exclude-standard'],
  gitOptions,
)
let paths = new Set<string>(['.'])
let names = listed
  .split('\0')
  .filter(name => name && existsSync(path.join(root, name)))
for (let name of names) {
  let current = name
  while (!paths.has(current)) {
    paths.add(current)
    current = path.posix.dirname(current)
  }
}
let documents = names
  .filter(name => name.startsWith('analysis/') && /\.mdx?$/iu.test(name))
  .sort()
  .map(name => readMarkdown(root, name))
let template = documents.find(
  document => document.name === 'analysis/prompts/_TEMPLATE.md',
)
if (!template) {
  throw new Error('Нет analysis/prompts/_TEMPLATE.md')
}
let prompts = 0
let links = 0
let artifacts = 0
for (let document of documents) {
  links += checkLinks(document, paths, errors)
  if (
    /^analysis\/prompts\/(?!README\.md$|_TEMPLATE\.md$)/u.test(document.name)
  ) {
    prompts += 1
    checkPrompt(document, template, errors)
    artifacts += checkArtifacts(document, paths, errors)
  }
}
let citations = documents.flatMap(document => sourceReferences(document))
let mainFiles = new Set<string>()
let websiteFiles = new Set<string>()
for (let { file } of citations) {
  if (file.startsWith('website/')) {
    websiteFiles.add(file.slice('website/'.length))
  } else {
    mainFiles.add(file)
  }
}
let counts = countLines(root, mainSha, mainFiles)
for (let [file, count] of countLines(website, websiteSha, websiteFiles)) {
  counts.set(`website/${file}`, count)
}
for (let { location, file, target, first, last } of citations) {
  let count = counts.get(file)
  if (count === undefined) {
    errors.push(`${location} нет в снимке ${target}`)
  } else if (first < 1 || first > last || last > count) {
    errors.push(`${location} неверный диапазон ${target}, всего строк ${count}`)
  }
}
console.log(
  `Markdown ${documents.length} · промпты ${prompts} · ссылки ${links} · материалы Git ${artifacts} · ссылки на строки ${citations.length} · файлы Mootant ${mainFiles.size} · файлы сайта ${websiteFiles.size} · ошибки ${errors.length}`,
)
if (errors.length > 0) {
  console.error(errors.toSorted().join('\n'))
  process.exitCode = 1
}
