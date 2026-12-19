# Вторая проверка графа зависимостей, кэша и `--since`

[Основная серия](cache.md) · [Сводная таблица](../02-bugs.md) · [Машина и исходный SHA](../00-baseline.md)

Каждый опыт проведён в отдельном дереве `experiment/*` от `219ac2d3c560f8e768cada9262455506baf9ded0`. Linux 6.18.64, Node 24.22.3, pnpm 11.25.0, Git 2.56.1, Vitest 5.1.2, Mocha 12.0.3, Jest 30.5.2. Для корректности проверял статусы и файлы убийства на полных id, код выхода с порогом 100 (в отдельной пробе Git также 50) и результат обычного запуска раннера с физической заменой. Время запусков не сравниваю. В таблицах `dry` обозначает число запусков без мутантов, `cached` — использование сохранённого вердикта.

| ID | Описание | Серьёзность | Статус | Место в коде | Воспроизведение |
|---|---|---|---|---|---|
| [BUG-981](../prompts/BUG-981.md) | Чтение существующего файла после отказа в записи или открытия на добавление пропадает из ключа вердикта | high | подтверждён | `adapters/shared/track-file-reads.ts:299`, `adapters/shared/track-file-inputs.ts:60` | [Патч](../experiments/BUG-981.diff), `node test/repros/BUG-981.ts exclusive node` |
| [BUG-982](../prompts/BUG-982.md) | С GIT_DIFF_OPTS контекст попадает в выборку --since, следующий изменённый файл может выпасть. Порог ошибается в обе стороны | medium | подтверждён | `core/git/run-git.ts:48`, `core/git/parse-unified-diff.ts:47` | [Патч](../experiments/BUG-982.diff), `bash test/repros/BUG-982.sh pass` |
| [BUG-983](../prompts/BUG-983.md) | `--incremental` оставляет старый результат при правке декларации того же файла, прочитанной через реэкспорт | medium | подтверждён | `core/generate/get-mutant-regions.ts:157`, `core/cache/prepare-run-cache.ts:315` | [Патч](../experiments/BUG-983.diff), `node test/repros/BUG-983.ts barrel` |
| [BUG-984](../prompts/BUG-984.md) | После переноса корня вместе с кэшем путь проекта меняет поведение теста, но ключ вердикта остаётся прежним | medium | подтверждён | `core/cache/get-environment-key.ts:78`, `core/cache/create-run-cache.ts:236` | [Патч](../experiments/BUG-984.diff), `node test/repros/BUG-984.ts cwd node` |
| [BUG-985](../prompts/BUG-985.md) | Добавление более близкой копии пакета сохраняет старый граф и вердикт в тёплом запуске | medium | подтверждён | `core/cache/hash-project-tree.ts:80`, `core/cache/check-dry-snapshot.ts:43` | [Патч](../experiments/BUG-985.diff), `node test/repros/BUG-985.ts shadow node` |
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

[Патч](../experiments/BUG-981.diff) общий для следующих проб `node:fs`. Применить в отдельном дереве с зависимостями и сборкой. Первый запуск исследует только трекер, второй запускает CLI и обычный тест с физической заменой. Полная матрица в [BUG-981](../prompts/BUG-981.md). [Независимый повтор](../data/verification/cache-review.md) подтверждает наблюдение.

```sh
git fetch origin analysis/2026-12
git show FETCH_HEAD:analysis/experiments/BUG-981.diff | git apply
node --import tsx test/repros/BUG-981-reads.ts writes
node test/repros/BUG-981.ts exclusive node
```

## BUG-986 и BUG-987. Чтения без попытки записи

У двух соседних случаев другой механизм. В [контроле без CLI](../data/cache-round2/reads.jsonl) тест прочитал исходные байты, трекер поставил `read = false` и `owned = false`. Значение `owned` показывает, отмечен ли путь собственным выводом. В [сквозной проверке](../data/cache-round2/file-input.jsonl) оба пути на node:test дали старое убийство с порогом 100, новый dry run и неверный код 0. С `--no-cache` получены Survived и код 1, обычный тест с физически изменённым исходником прошёл.

- [BUG-986](../prompts/BUG-986.md). Функция `exclude` в `globSync` читает файл с правилом отбора. Тест выбирает комиссию в зависимости от того, остались ли товары. Во время вызова фильтра действует запрет на регистрацию внутренних чтений `fs` (`adapters/shared/track-file-reads.ts:273`, `adapters/shared/track-file-reads.ts:324`). Для асинхронного обходчика есть отдельная обработка завершающего callback, но функции в опциях она не затрагивает (`adapters/shared/track-file-reads.ts:770`). В пробе трекера тот же провал у `cpSync.filter`. Его файл правил находится вне копируемого каталога. Исключение для копируемого `node_modules` здесь не действует (`website/content/guide/configuration.mdx:412`). Регистрация должна возобновляться при передаче управления пользовательскому коду. Вызывать фильтр второй раз для поиска его зависимостей опасно из-за побочных эффектов.
- [BUG-987](../prompts/BUG-987.md). `await (await openAsBlob('input')).text()` читает тот же обычный файл. Метод отсутствует в наборе чтений, для которых установлены обёртки (`adapters/shared/track-file-reads.ts:15`, `adapters/shared/track-file-reads.ts:230`). Достаточно проверить регистрацию пути при открытии, избегая дополнительной загрузки байтов в память. В ноябре [BUG-415](https://github.com/mootantjs/mootant/blob/380804aa3b96bcc3bc01e9851e77b35e185bdc3f/analysis/02-bugs.md#L160) касался нативного чтения через `process.loadEnvFile`. Здесь отдельный метод самого `node:fs`. Приоритет low соответствует узкому способу чтения.

[Дополнительная серия](../data/cache-round2/filters-blob.jsonl) проверяет оба способа чтения ещё на трёх раннерах и в обратном направлении на node:test. Все восемь повторов с включённым кэшем вернули прежний вердикт. Прогон без кэша и обычный тест после физической замены согласны. При обратной правке старый Survived блокирует порог 100, хотя мутант теперь убит. В варианте CommonJS у Jest дополнительный мутант оставляет score 50 вместо 0.

Оба файла входят в обещанный набор (`website/content/guide/configuration.mdx:389`, `website/content/guide/configuration.mdx:404`). Временная мера — читать настройки обычным `readFileSync` до начала обхода или отключать кэш. У `--no-cache` нет эффекта очистки (`website/content/guide/configuration.mdx:419`). После установки общего патча команды выполняются по отдельности.

```sh
node --import tsx test/repros/BUG-981-reads.ts filters
node --import tsx test/repros/BUG-981-reads.ts blob
node test/repros/BUG-981.ts glob node
node test/repros/BUG-981.ts blob node
```

## BUG-982. Контекст Git меняет состав `--since`

**Подтверждён, medium.** В командной строке установлен `GIT_DIFF_OPTS=--unified=2`. Git 2.56.1 отдаёт две строки контекста, хотя инструмент запрашивает ноль. [Два тестовых набора](../data/cache-round2/BUG-982.jsonl) проверяют три функции. Вторая поменяла `a + b` на `a - b`. В `block` крайние функции тестируются с нулевым вторым аргументом. В `pass` с нулём проверяется только изменённая функция.

| Тест и условия | Строки в `list` и `run` | Вердикты по порядку | Score | Код при пороге 50 |
|---|---|---|---:|---:|
| `block`, по умолчанию или `diff.context=2` | 2 | Killed | 100 | 0 |
| `block`, переменная окружения | 1, 2, 3 | Survived, Killed, Survived | 33,33 | 1 |
| `pass`, по умолчанию или `diff.context=2` | 2 | Survived | 0 | 1 |
| `pass`, переменная окружения | 1, 2, 3 | Killed, Survived, Killed | 66,67 | 0 |

Все три вердикта в каждом наборе подтверждены физической заменой по одному. Для крайних строк это `a + b → a`, для второй `a - b → a + b`. Сначала контроль для соседей использовал неверно угаданную замену. В сохранённой версии сверяется фактическое поле `replacement`. Причина смены результата — добавленные соседние строки. Они не заменяют пропущенного кандидата и по контракту не нужны (`website/content/guide/cli.mdx:129`, `website/content/guide/cli.mdx:143`).

В [контроле с двумя файлами](../data/cache-round2/BUG-982-pair.jsonl) контекст состоит из четырёх строк комментариев. Первый заголовок `@@ -1,5 +1,5 @@` даёт длину тела 10 вместо 6. Парсер съедает ещё четыре строки, включая `+++ b/src/second.js`, и приписывает новый диапазон первому файлу. Потерян выживший мутант второго файла `4caw1jdch2bg`. При отдельной физической замене в первом файле тест падает, во втором проходит. При пороге 100 это меняет 50 и код 1 на 100 и код 0. При контексте 1 заголовок второго файла остаётся видимым.

Окружение передаётся целиком (`core/git/run-git.ts:48`). Параметр `--unified=0` не спасает (`core/git/read-changed-lines.ts:26`). Парсер пропускает в теле сумму старой и новой длины, берёт весь новый диапазон (`core/git/parse-unified-diff.ts:47`, `core/git/parse-unified-diff.ts:52`). Пересечение с этими строками затем достаточно для отбора (`core/files/select-changed-mutants.ts:55`). [BUG-982](../prompts/BUG-982.md) предлагает исключить переменную у дочернего Git. [Отдельная ошибка типов и путей](../prompts/BUG-928.md) не участвует. Временная мера — запуск с `env -u GIT_DIFF_OPTS`. [Патч](../experiments/BUG-982.diff) содержит `bash test/repros/BUG-982.sh block`, `bash test/repros/BUG-982.sh pass`, `bash test/repros/BUG-982-pair.sh`. Запускай отдельно из корня собранного проекта.

## BUG-983. Зависимость возвращается через реэкспорт

**Подтверждён, medium.** В [фикстуре](../experiments/BUG-983.diff) мутируется только `src/check.js`. В нём меняется только `export const price = 1` на 0. Та же декларация нужна для вычисления комиссии внутри функции `diff`. Тест с неизменным аргументом 1 проверяет, что остаток не больше 10. При замене `a - fee` на `a + fee` он ловит добавление комиссии 1, но нулевую комиссию различить не может. Для чистоты проверки две строки со вспомогательными вычислениями исключены из генерации мутантов одинаковой директивой во всех вариантах. Изменять код потребителя, второй мутируемый файл или свойство объекта не требуется.

| Как `diff` получает ставку | До | С `--incremental` | Обычный повтор и `--no-cache` | Физическая замена |
|---|---|---|---|---|
| Прямо в файле, `let rate = price` | Killed | Survived | Survived | проходит |
| `index.js` реэкспортирует `price as rate` из `check.js` | Killed | **Killed** | Survived | проходит |
| Тот же реэкспорт, ставка 0 → 1 | Survived | **Survived** | Killed | падает |
| Импорт из самого `./check.js` с переименованием | Killed | **Killed** | Survived | проходит |
| Независимая `rate = 1` | Killed | Killed | Killed | падает |

[Пять серий node:test](../data/cache-round2/BUG-983.jsonl). У мутанта `8dfyagr2hetw` при реэкспорте остались `cached = true`, score 100 и код 0 вместо 0 и 1. Обратная правка меняет знак ошибки. Предупреждение `incremental-reuse` есть во всех случаях использования одного региона (`core/run-mutants.ts:798`). Оно полезно, поскольку повтор в штатном режиме действительно исправляет результат.

Реализация следует по ссылкам на декларации и записи локальных имён (`core/generate/get-mutant-regions.ts:153`). Для импортированного имени цепочка заканчивается на неизменённом импорте. Полный файл исключён из внешних зависимостей региона (`core/cache/prepare-run-cache.ts:315`, `core/cache/get-test-file-keys.ts:50`). Достаточно совпадения региона (`core/cache/create-run-cache.ts:245`, `core/cache/create-run-cache.ts:271`). Сайт явно обещает учитывать код, от которого декларация зависит в том же файле, при этом предупреждает о правке вызывающего кода и другого мутируемого файла (`website/content/guide/configuration.mdx:488`, `website/content/guide/configuration.mdx:495`). [Ноябрьский BUG-417](https://github.com/mootantjs/mootant/blob/380804aa3b96bcc3bc01e9851e77b35e185bdc3f/analysis/02-bugs.md#L162) относился к записи свойства. В этой пробе используются только именованные привязки ESM.

[BUG-983](../prompts/BUG-983.md) предлагает проверить консервативный учёт экспортов для регионов с импортами. Цена ошибки в другую сторону — потеря большей части ускорения файлов с частыми импортами. Не стоит вводить второй резолвер модулей по одному примеру. Для повтора после применения патча выполни `node test/repros/BUG-983.ts barrel`, затем `barrel reverse`, `self`, `local`, `unrelated`.

## BUG-984. Перенос рабочей копии с сохранённым кэшем

**Подтверждён, medium.** [Тестовый проект](../experiments/BUG-984.diff) лежит в каталоге `retail`. Тест выбирает комиссию 1 или 0 в зависимости от имени рабочей директории. Переименовано всё дерево в `wholesale`, включая его кэш. Тексты исходника и теста, настройки и входные файлы остались прежними.

Во [всех четырёх адаптерах](../data/cache-round2/BUG-984.jsonl) произошёл новый dry run. Затем получен старый Killed с кодом 0 при пороге 100. `--mutant` ошибку сохранил. С `--no-cache` у цели `rvty73fpqf8v` получен Survived, код 1. Физическая мутация выживает. На node:test подтверждены обратная смена статуса, аналогичная зависимость через `import.meta.url` и корректное попадание в кэш при независимой от пути проверке. Первые два примера не требуют изменения какой-либо переменной окружения.

Снимок сухого запуска учитывает и корень, и `cwd` (`core/cache/get-dry-snapshot-key.ts:66`). А для отдельных вердиктов ключи построены на относительных путях (`core/cache/get-environment-key.ts:78`, `core/cache/list-file-hashes.ts:29`, `core/cache/create-run-cache.ts:236`). Это сознательная переносимость, закреплённая в `test/core/cache/get-environment-key.test.ts:96`. Сайт обещает новый dry run при смене каталога (`website/content/guide/configuration.mdx:398`), и этот этап работает. Неявная предпосылка для отдельных вердиктов — независимость поведения теста от самого абсолютного пути.

[BUG-984](../prompts/BUG-984.md) сопоставляет выигрыш от доверия к перенесённому кэшу и риск ложного прохождения порога. Полная привязка к абсолютному корню обнулит часть попаданий при восстановлении кэша в новом каталоге CI. До выбора политики в чувствительных к пути проектах кэш между разными корнями не переносить. Повтор — `node test/repros/BUG-984.ts cwd node`, затем замени `node` на `vitest`, `mocha`, `jest`. Остальные контроли — `cwd node reverse`, `module node`, `stable node`.

## BUG-985. Новая зависимость расположена ближе к тесту

**Подтверждён, medium.** В проекте установлен `node_modules/price-policy` со ставкой 1. Тест загружает пакет через `import rate from 'price-policy'`. После сохранения вердикта в `test/node_modules/price-policy` появилась вторая копия со ставкой 0. Все прежние файлы остались неизменными. Путь лежит внутри проекта. Тест прямо импортирует пакет, не перечисляет каталоги и не пользуется процессами-помощниками. Исключения на сайте для подобных вспомогательных входов здесь не действуют (`website/content/guide/configuration.mdx:389`, `website/content/guide/configuration.mdx:407`, `website/content/guide/configuration.mdx:410`).

[Прогон node:test](../data/cache-round2/BUG-985.jsonl) в `shadow` вернул для `rvty73fpqf8v` Killed, score 100 и код 0. Запуска без мутаций не было. И `--mutant`, и `--no-cache` дали Survived, 0 и код 1. Тест с физической мутацией проходит. Здесь достаточно повторно построить граф через `--mutant` (`core/run-mutants.ts:445`). Предположение о сбое при обычной правке `exports` в `package.json` не подтвердилось ни в одном из четырёх адаптеров. Прямая правка загруженного файла в node:test тоже обрабатывается верно. Это контроль на отличие от [ноябрьского BUG-410](https://github.com/mootantjs/mootant/blob/380804aa3b96bcc3bc01e9851e77b35e185bdc3f/analysis/02-bugs.md#L120), для такого изменения в основном проекте есть тест `test/adapters/node-test/index.test.ts:1671`.

При добавлении более близкой копии прежний Killed воспроизвели все четыре адаптера. У Jest свежий полный score равен 50 из-за второго мутанта, у других адаптеров — 0. В обратном случае на node:test тёплый запуск сохранил Survived, хотя физическая замена теперь приводит к ошибке. Дополнительные контроли из [того же журнала](../data/cache-round2/BUG-985.jsonl) различают две причины пересчёта.

| Что добавилось вместе с более близкой копией | Dry run | Целевой вердикт | Проверка без кэша |
|---|---:|---|---|
| `shadow`, новый каталог `test/node_modules` | 0 | Killed из кэша | Survived |
| `nested`, каталог есть, изменён `test/node_modules/.package-lock.json` | 0 | Killed из кэша | Survived |
| `root`, создан `node_modules/.package-lock.json` в корне | 1 | Survived пересчитан | Survived |

Файлы установки созданы в фикстуре. Проверяется реакция на структуру проекта. Менеджер пакетов внутри фикстуры не запускался.

В [снимке node:test](../data/cache-round2/BUG-985-inputs.json) по имени `price-policy` видны только корневые `package.json` и `retail.js`. Проверить в созданной сценарием `shadow node` папке можно без вывода переменных окружения тестового проекта.

```sh
node --input-type=module - <<'JS'
import { readFileSync } from 'node:fs'
import path from 'node:path'

let snapshot = JSON.parse(readFileSync('node_modules/.cache/mootant/dry-v9.json', 'utf8'))
for (let [file] of snapshot.files) {
  if (file.includes('price-policy/')) console.log(path.relative(process.cwd(), file))
}
JS
```

В снимок попадает набор известных зависимостей (`core/cache/create-dry-snapshot.ts:92`). Его проверка ищет изменения прежних входов и дерева (`core/cache/check-dry-snapshot.ts:43`, `core/cache/check-dry-snapshot.ts:56`). Из дерева исключены все `node_modules` (`core/cache/hash-project-tree.ts:20`, `core/cache/hash-project-tree.ts:80`). Сведения об установке ищутся от корня вверх (`core/cache/list-install-states.ts:29`). Граф можно повторить раньше, чем загрузчик узнает о новой зависимости (`core/run-mutants.ts:902`, `core/run-mutants.ts:921`).

[BUG-985](../prompts/BUG-985.md) предлагает проверить ограниченный учёт появления новых имён пакетов. Содержимое всех установленных файлов для этого считывать не требуется. До исправления после такой установки удалить сохранённый снимок dry run (`website/content/guide/configuration.mdx:464`). [Патч](../experiments/BUG-985.diff) воспроизводит `node test/repros/BUG-985.ts shadow node`. Остальные режимы и команды приведены в промпте.
