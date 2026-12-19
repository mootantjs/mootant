# Вторая проверка графа зависимостей, кэша и `--since`

[Основная серия](cache.md) · [Сводная таблица](../02-bugs.md) · [Машина и исходный SHA](../00-baseline.md)

Каждый опыт проведён в отдельном дереве `experiment/*` от `219ac2d3c560f8e768cada9262455506baf9ded0`. Linux 6.18.64, Node 24.22.3, pnpm 11.25.0, Git 2.56.1, Vitest 5.1.2, Mocha 12.0.3, Jest 30.5.2. Для корректности проверял статусы и файлы убийства на полных id, код выхода с порогом 100 и результат обычного запуска раннера с физической заменой. Время запусков не сравниваю. В таблицах `dry` обозначает число запусков без мутантов, `cached` — использование сохранённого вердикта.

| ID | Описание | Серьёзность | Статус | Место в коде | Воспроизведение |
|---|---|---|---|---|---|
| [BUG-981](../prompts/BUG-981.md) | Чтение существующего файла после отказа в записи или открытия на добавление пропадает из ключа вердикта | high | подтверждён | `adapters/shared/track-file-reads.ts:299`, `adapters/shared/track-file-inputs.ts:60` | [Патч](../experiments/BUG-981.diff), `node test/repros/BUG-981.ts exclusive node` |
| [BUG-986](../prompts/BUG-986.md) | Чтения пользовательских фильтров glob и cp скрыты от кэша | medium | подтверждён | `adapters/shared/track-file-reads.ts:273`, `adapters/shared/track-file-reads.ts:324` | [Патч](../experiments/BUG-981.diff), `node test/repros/BUG-981.ts glob node` |
| [BUG-987](../prompts/BUG-987.md) | При чтении файла через openAsBlob кэш повторяет старый Killed | low | подтверждён | `adapters/shared/track-file-reads.ts:15`, `adapters/shared/track-file-reads.ts:230` | [Патч](../experiments/BUG-981.diff), `node test/repros/BUG-981.ts blob node` |

## Вход, который читает только активный мутант

**Здесь проблемы не нашлось.** `diff(1, 1)` с исходным `a - b` даёт 0, после замены на `a + b` даёт 2. По этому индексу тест выбирает тариф. В обычном запуске файл `inputs/2.txt` вообще не нужен. Если кэш учитывать только по файлам, которые прочитал dry run, правка второго тарифа сохранит старый вердикт.

[Восемь контрольных прогонов](../data/cache-round2/mutant-input.jsonl) опровергают это предположение для проверенных входов. Во всех четырёх адаптерах при правке файла с `paid` на `free` мутант `rvty73fpqf8v` сменил Killed на Survived. Тёплый запуск его пересчитал, следующий `--mutant` повторил уже правильный результат из кэша. В node:test проверены также обратная смена, прямое чтение обоих файлов, переменная окружения `PRICE_2` и динамическая загрузка модуля второго тарифа. Физический контроль во всех случаях совпал. Дополнительные входы сохраняются вместе с результатом и проверяются при чтении (`core/cache/create-run-cache.ts:363`, `core/cache/save-run-cache.ts:119`, `core/cache/create-run-cache.ts:314`).

[Фикстура](../experiments/mutant-input.diff) создаёт чистую копию проекта на каждый вызов. Сценарии остальных разделов запускаются по такой же схеме из отдельного дерева с установленными зависимостями и сборкой базовой версии. В них падение утверждения после печати JSON означает обнаруженное расхождение. Версии зависимостей основного проекта и lockfile не менялись.

```sh
git fetch origin analysis/2026-12
git show FETCH_HEAD:analysis/experiments/mutant-input.diff | git apply
pnpm install --frozen-lockfile
pnpm build
for runner in node vitest mocha jest; do
  node test/repros/mutant-input.ts file "$runner"
done
node test/repros/mutant-input.ts file node tighten
node test/repros/mutant-input.ts environment node
node test/repros/mutant-input.ts module node
node test/repros/mutant-input.ts read-both node
```

## BUG-981. Неудачная запись скрывает существующий файл

**Подтверждён, high.** Тест создаёт файл с начальными настройками, только если файла ещё нет. `writeFileSync('input', 'default', { flag: 'wx' })` в опыте всегда возвращает ошибку `EEXIST`. Тест ловит её и читает существующий файл. При `a` он проверяет `diff(10, 1) === 9`, при `b` — `diff(10, 0) === 10`. Переписан единственный байт настройки между двумя запусками. Ни код, ни тест не менялись.

[Прогон с кэшем по умолчанию](../data/cache-round2/file-input.jsonl) на `rvty73fpqf8v`, физическая замена `a - b` на `a + b`. В таблице статус целевого мутанта, общий score и код выхода CLI. Первое направление во всех раннерах и обратное в node:test.

| Адаптер | До изменения | После изменения | После изменения без кэша | Обычный тест с мутацией |
|---|---|---|---|---|
| node:test, Vitest, Mocha | Killed, 100, 0 | Killed, 100, 0 | Survived, 0, 1 | прошёл |
| Jest | Killed, 100, 0 | Killed, 100, 0 | Survived, 50, 1 | прошёл |
| node:test, наоборот | Survived, 0, 1 | Survived, 0, 1 | Killed, 100, 0 | упал на сравнении 11 с 9 |

У Jest в CommonJS-фикстуре есть ещё один мутант. Во всех пяти опытах `dry = 1`, у цели `cached = true`, диагностика пуста. Устаревшее убийство приписано `test/check.test.js`. Повтор с `--mutant` также возвращает неверный статус. Для node:test такой же эффект дают успешное добавление пустой строки и открытие `a+` с немедленным закрытием. Прямое чтение настройки без попытки записи правильно пересчитывает мутанта.

В [отдельной пробе трекера](../data/cache-round2/reads.jsonl) после `EEXIST`, в том числе от `fs.promises.writeFile`, прочитаны исходные байты, а файл уже считается собственным выводом теста. Пометка ставится до выполнения записи (`adapters/shared/track-file-reads.ts:299`, `adapters/shared/track-file-reads.ts:320`). Последующее чтение игнорируется (`adapters/shared/track-file-inputs.ts:60`). У `a+` пометка следует из широкой классификации `a` и `w` (`adapters/shared/track-file-reads.ts:609`, `adapters/shared/track-file-reads.ts:835`). Трекер должен различать попытку записи и действительную замену содержимого. Иначе порог может пропустить дефект в CI. Наоборот, безусловное добавление всех результатов записи в ключ будет сбрасывать кэш на собственных временных файлах. Проверка `generated` оставляет такой случай отдельно.

[Патч](../experiments/BUG-981.diff) общий для следующих проб `node:fs`. Применить в отдельном дереве с зависимостями и сборкой. Первый запуск исследует только трекер, второй запускает CLI и обычный тест с физической заменой. Полная матрица в [BUG-981](../prompts/BUG-981.md).

```sh
git fetch origin analysis/2026-12
git show FETCH_HEAD:analysis/experiments/BUG-981.diff | git apply
node --import tsx test/repros/BUG-981-reads.ts writes
node test/repros/BUG-981.ts exclusive node
```

## BUG-986 и BUG-987. Чтения без попытки записи

У двух соседних случаев другой механизм. В [контроле без CLI](../data/cache-round2/reads.jsonl) тест прочитал исходные байты, трекер поставил `read = false` и `owned = false`. Значение `owned` показывает, отмечен ли путь собственным выводом. В [сквозной проверке](../data/cache-round2/file-input.jsonl) оба пути на node:test дали старое убийство с порогом 100, новый dry run и неверный код 0. С `--no-cache` получены Survived и код 1, физически изменённый тест прошёл.

- [BUG-986](../prompts/BUG-986.md). Функция `exclude` в `globSync` читает файл с правилом отбора. Тест выбирает комиссию в зависимости от того, остались ли товары. Во время вызова фильтра действует запрет на регистрацию внутренних чтений `fs` (`adapters/shared/track-file-reads.ts:273`, `adapters/shared/track-file-reads.ts:324`). Для асинхронного обходчика есть отдельная обработка завершающего callback, но функции в опциях она не затрагивает (`adapters/shared/track-file-reads.ts:770`). В пробе трекера тот же провал у `cpSync.filter`. Его файл правил находится вне копируемого каталога. Исключение для копируемого `node_modules` здесь не действует (`website/content/guide/configuration.mdx:412`). Регистрация должна возобновляться при передаче управления пользовательскому коду. Вызывать фильтр второй раз для поиска его зависимостей опасно из-за побочных эффектов.
- [BUG-987](../prompts/BUG-987.md). `await (await openAsBlob('input')).text()` читает тот же обычный файл. Метод отсутствует в наборе чтений, для которых установлены обёртки (`adapters/shared/track-file-reads.ts:15`, `adapters/shared/track-file-reads.ts:230`). Достаточно проверить регистрацию пути при открытии, избегая дополнительной загрузки байтов в память. В ноябре [BUG-415](https://github.com/mootantjs/mootant/blob/380804aa3b96bcc3bc01e9851e77b35e185bdc3f/analysis/02-bugs.md#L160) касался нативного чтения через `process.loadEnvFile`. Здесь отдельный метод самого `node:fs`. Приоритет low соответствует узкому способу чтения.

Оба файла входят в обещанный набор (`website/content/guide/configuration.mdx:389`, `website/content/guide/configuration.mdx:404`). Временная мера — читать настройки обычным `readFileSync` до начала обхода или отключать кэш. У `--no-cache` нет эффекта очистки (`website/content/guide/configuration.mdx:419`). После установки общего патча команды выполняются по отдельности.

```sh
node --import tsx test/repros/BUG-981-reads.ts filters
node --import tsx test/repros/BUG-981-reads.ts blob
node test/repros/BUG-981.ts glob node
node test/repros/BUG-981.ts blob node
```
