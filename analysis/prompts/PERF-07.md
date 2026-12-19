# PERF-07 — Проверить ускоренную передачу AST из oxc при ограниченной памяти

> Источник — [Замеры генерации](../performance/generation.md) · analysis/2026-12  
> Польза — сократить разбор замен и файлов при формировании списков и запуске мутаций  
> Приоритет — medium  
> Риск для вердиктов — medium  
> Трудоёмкость — M  
> Что ломает — ничего  
> Тип — прототип с критерием «делать / не делать»

## Контекст

В mootantjs/mootant oxc-parser 0.163.0 по умолчанию передаёт AST через JSON. [Та же версия библиотеки](https://unpkg.com/oxc-parser@0.163.0/README.md) поддерживает rawTransfer с отдельной проверкой возможностей среды. Большинство обращений в генераторе относятся к коротким заменам. Ускорение особенно заметно на них.

## Доказательства

На `list core --json` чтение инструкций с rawTransfer дало 3 319,5 [3 234,0–3 578,6] → 2 648,1 [2 453,8–3 028,1] мс, n=4, пик RSS 273 → 203 MiB. В отдельном опыте только для полного исходника 3 196,7 [3 064,4–3 352,7] → 2 827,8 [2 641,3–3 245,9] мс, n=5. Совместный выигрыш из этих величин получить нельзя. При первом обращении процесс резервирует около 2 GiB виртуальной памяти, дополнительный VmPeak достигает 6 GiB, см. [измерения](../data/generation/memory.jsonl). При `ulimit -v 3145728` в [отдельной пробе](../data/generation/limit.log) у базы три успешных запуска, у патча stmt три отказа выделить буфер. Замеры получены на Linux x86-64 с Node 24.22.3. Квадратные скобки показывают минимум и максимум. У каждого патча на одной небольшой фикстуре совпали все 12 вердиктов четырёх раннеров.

В [новой серии](../data/generation/guarded-list.jsonl) отдельный патч guarded включил оба места и возврат к обычному парсеру при точном совпадении текста ошибки. Медиана четырёх повторов `list core` 3 286,5 [3 154,8–3 387,9] → 2 450,3 [2 332,0–2 559,7] мс, экономия 25,4%. Пиковый RSS 270 → 192 MiB, совпали все 12 вердиктов. На лимите 3 GiB у обеих сборок [по три успешных запуска](../data/generation/guarded-limit.log). Текст исключения не подтверждён как стабильная часть контракта библиотеки.

Сохрани исходную сборку из чистого checkout в отдельном рабочем дереве без новой ветки. Команды выполняй в одной сессии Bash на Linux с Python 3.9+. Патч из ветки анализа служит ориентиром, проверь его содержимое перед переносом.

```bash
set -euo pipefail
root=$PWD
lab=$(mktemp -d)
git fetch origin analysis/2026-12
git archive FETCH_HEAD analysis/bench/generation analysis/architecture/verdicts.sh analysis/tools/compare-verdicts.mjs analysis/experiments/perf-generation-stmt.diff analysis/experiments/perf-generation-raw.diff analysis/experiments/perf-generation-guarded.diff | tar -x -C "$lab"
scripts=$lab/analysis/bench/generation
cat "$lab"/analysis/experiments/*.diff
git worktree add --detach "$lab/control" HEAD
(cd "$lab/control" && SKIP_SIMPLE_GIT_HOOKS=1 pnpm install --frozen-lockfile && pnpm build)
(cd "$lab/control" && bash "$lab/analysis/architecture/verdicts.sh" "$lab/before")
SKIP_SIMPLE_GIT_HOOKS=1 pnpm install --frozen-lockfile
```

## Состояние на main

База `219ac2d3c560f8e768cada9262455506baf9ded0`. Синтетическая функция для проверки текста строится в `core/text/parse-statement.ts:43`, через неё читаются и выражения (`core/text/parse-expression.ts:27`). Программа целиком и повторная попытка CommonJS читаются в `core/parser/parse-program.ts:61` и `core/parser/parse-program.ts:68`. Сначала проверь, сохранилось ли это в текущем main.

## Что сделать

1. Проверь исходные патчи stmt и raw порознь. Для совместной проверки примени отдельный патч guarded на исходную базу. Он меняет оба места и добавляет возврат к обычному режиму на конкретной ошибке выделения памяти. Используй один механизм выбора способа переноса для синхронного parseSync. Не меняй язык, sourceType, preserveParens, длину текста, удаление hashbang или условия второго вызова.
2. При отсутствии поддержки `rawTransferSupported()` оставь обычный путь. Разбери поведение выделения памяти в изолированном процессе при низком лимите. Возврат к обычному чтению при отказе должен сохранить исходные диагностики. Не перехватывай произвольные ошибки разбора ради повтора. Если отказ нельзя безопасно распознать до вызова, сохрани обычный режим по умолчанию.
3. Проверь вывод при иной архитектуре или подставном отрицательном ответе функции поддержки, в нескольких процессах и на первой поддерживаемой версии Node. Если остаётся только opt-in, зафиксируй предложение отдельно для решения автора, не добавляй молча параметр CLI.

## Как проверить

Запусти также `pnpm exec vitest run test/core/parser test/core/text test/core/generate`. Микрозамеры проверяют полное равенство результатов разбора файлов и замен, в том числе ошибочных, на контекстах с await, yield, JSX, CommonJS, BigInt, RegExp и Unicode. Добавь плагин, наблюдающий порядок свойств узлов и комментарии. Для каждой конфигурации ниже используй новый lab либо новые выходные пути. Последний сценарий ограничивает адресное пространство дочернего Node до 3 GiB и печатает выход каждого процесса. Проверь каждый код вручную.

```bash
pnpm build
cd "$lab/control"
python3 "$scripts/run.py" "$lab/list" base=. stmt="$root" --rounds 6 --tasks core,dense
node --expose-gc "$scripts/statements.mjs" base=. stmt="$root" > "$lab/phase.jsonl"
python3 "$scripts/table.py" "$lab/list/list.jsonl" "$lab/phase.jsonl"
node --expose-gc "$scripts/phase.mjs" base=. raw="$root" > "$lab/raw.jsonl"
python3 "$scripts/table.py" "$lab/raw.jsonl"
node "$scripts/memory.mjs" base=. stmt="$root" > "$lab/memory.jsonl"
python3 "$scripts/table.py" "$lab/memory.jsonl"
bash "$scripts/limit.sh" base=. trial="$root"
cd "$root"
bash "$lab/analysis/architecture/verdicts.sh" "$lab/after"
for runner in node-test jest mocha vitest; do
  node "$lab/analysis/tools/compare-verdicts.mjs" "$lab/before/$runner.json" "$lab/after/$runner.json" --strict
done
pnpm test
```

Запускай замеры без параллельной нагрузки. Учитывай медиану и полный диапазон wall, CPU и пикового RSS. Проверка CLI сопоставляет stdout и stderr побайтно через SHA-256 и требует exit 0. Строгое сравнение включает полный id, статус, `killedIn`, причину и убивший тест.

## Риски и границы

В [реализации библиотеки](https://unpkg.com/oxc-parser@0.163.0/src-js/raw-transfer/common.js) строки 67–74 объясняют размер буфера, строки 147–175 описывают удержание. Даже при меньшем резидентном пике новая сборка может перестать работать в средах с лимитом адресного пространства. Проверка поддержки платформы не даёт гарантий по доступной памяти.

## Связанные промпты

[PERF-08](PERF-08.md) сокращает число вызовов парсера. Сначала оцени изменения по отдельности.

## Критерий готовности

Переход к обычному внедрению допустим при ускорении list core минимум на 10% в шести повторах, без роста пикового RSS свыше 5% и без новых отказов при ограничениях, с которыми база справляется. При невозможности обеспечить это верни доказательства и решение оставить прежний путь. Требуются ноль расхождений вердиктов и зелёный `pnpm test` целиком, включая 100% покрытия по правилам проекта.

## Ограничения

TypeScript, ESM, одна функция на файл, JSDoc, `let`, зеркальные пути в `test/`, строгий ESLint, knip, cspell. Сайт меняется отдельно в mootantjs/website. Не правь changelog вручную. Не создавай коммитов, веток и PR. Предложи Conventional Commit с `!` для breaking change.
