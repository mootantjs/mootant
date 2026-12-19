import { execFileSync } from 'node:child_process'
import { posix } from 'node:path'

/** Build a complete index from Git, excluding this index itself. */
let paths = execFileSync('git', ['ls-files', '-z', '--', 'analysis/'], {
  encoding: 'utf8',
})
let rows = [
  '# Указатель файлов',
  '',
  '[Резюме](README.md) · [Задания](prompts/README.md)',
  '',
  'Группировка по папкам. Обновить после добавления файлов в Git можно из корня репозитория командой `node analysis/tools/index/files.ts > analysis/files.md`.',
]
let groups = new Map<string, string[]>()
for (let path of paths.split('\0').filter(Boolean)) {
  let target = posix.relative('analysis', path)
  if (target === 'files.md') {
    continue
  }
  let group = target.split('/').slice(0, -1).slice(0, 2).join('/') || 'Обзор'
  let entries = groups.get(group) ?? []
  groups.set(group, entries)
  let display = group === 'Обзор' ? target : target.slice(group.length + 1)
  let href = target.split('/').map(part => encodeURIComponent(part)).join('/')
  entries.push('- [`' + display + '`](' + href + ')')
}
for (let [group, entries] of groups) {
  rows.push('', '## ' + group, '', ...entries)
}
console.log(rows.join('\n'))
