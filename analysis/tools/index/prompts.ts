import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { basename } from 'node:path'

let categories = new Map([
  ['BUG', 'Ошибки'],
  ['PERF', 'Скорость'],
  ['TEST', 'Тесты'],
  ['ARCH', 'Архитектура'],
  ['SKILL', 'Агенты'],
  ['REL', 'Релиз'],
  ['FEAT', 'Функции'],
  ['DOCS', 'Сайт'],
])
let paths = execFileSync('git', ['ls-files', 'analysis/prompts'], {
  encoding: 'utf8',
}).split('\n')
let count = 0
let table = [
  '| ID | Название | Категория | Приоритет | Трудоёмкость | Что ломает |',
  '|---|---|---|---|---|---|',
]
for (let [prefix, category] of categories) {
  for (let path of paths.filter(file => basename(file).startsWith(prefix + '-'))) {
    let id = basename(path, '.md')
    let lines = readFileSync(path, 'utf8').split('\n')
    let title = lines[0]!.slice(('# ' + id + ' — ').length)
    let metadata = new Map(lines.filter(line => line.startsWith('> ')).map(line => {
      let [key, ...rest] = line.slice(2).split(' — ')
      return [key, rest.join(' — ').trim()]
    }))
    let row = ['[' + id + '](' + id + '.md)', title, category, metadata.get('Приоритет'),
      metadata.get('Трудоёмкость'), metadata.get('Что ломает')]
    if (row.some(value => !value)) throw new Error('Missing metadata in ' + id)
    table.push('| ' + row.map(value => value!.replaceAll('|', '\\|')).join(' | ') + ' |')
    count += 1
  }
}
console.log('# Порядок работы и указатель заданий\n')
console.log('Всего заданий — ' + count + '. Каждый файл можно передать в отдельную сессию. Исполнителю нужен checkout main и доступ на чтение к ветке анализа. DOCS выполняется в mootantjs/website. [Шаблон](_TEMPLATE.md) и [общий маршрут](../README.md).\n')
console.log('S — до часа, M — до дня, L — несколько дней, XL — больше недели. Приоритет отражает пользу и последствия, стоимость указана отдельно. Для экспериментов смотри условие принятия решения внутри файла.\n')
console.log(table.join('\n'))
