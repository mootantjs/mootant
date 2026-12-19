# PERF-06 — Убрать промежуточные массивы из обхода AST

> Источник — [Замеры генерации](../performance/generation.md) · analysis/2026-12  
> Польза — ускорить повторные обходы больших деревьев с сохранением порядка узлов  
> Приоритет — low  
> Риск для вердиктов — low  
> Трудоёмкость — S  
> Что ломает — ничего  
> Тип — прототип с критерием «делать / не делать»

## Контекст

В mootantjs/mootant итеративный `walkTree` используется и при индексировании, и при анализе областей видимости. Для каждого посещённого узла создаётся список детей, потом его перевёрнутая копия. Можно заполнять стек сразу при просмотре детей в обратном порядке.

## Доказательства

Обход 138 898 узлов 486 файлов дал 31,6 [30,1–38,7] → 21,3 [20,2–23,0] мс, n=8. На `list core --json` 3 196,7 [3 064,4–3 352,7] → 3 134,6 [3 073,7–3 720,5] мс, n=5. На всей команде выигрыш пока неустойчив, два круга из пяти быстрее базы, медиана CPU даже выше на 1,2%. Замеры получены на Linux x86-64 с Node 24.22.3. Квадратные скобки показывают минимум и максимум. У каждого патча на одной небольшой фикстуре совпали все 12 вердиктов четырёх раннеров.

Сохрани исходную сборку из чистого checkout в отдельном рабочем дереве без новой ветки. Команды выполняй в одной сессии Bash на Linux с Python 3.9+. Патч из ветки анализа служит ориентиром, проверь его содержимое перед переносом.

```bash
set -euo pipefail
root=$PWD
lab=$(mktemp -d)
git fetch origin analysis/2026-12
git archive FETCH_HEAD analysis/bench/generation analysis/architecture/verdicts.sh analysis/tools/compare-verdicts.mjs analysis/experiments/perf-generation-walk.diff | tar -x -C "$lab"
scripts=$lab/analysis/bench/generation
cat "$lab"/analysis/experiments/*.diff
git worktree add --detach "$lab/control" HEAD
(cd "$lab/control" && SKIP_SIMPLE_GIT_HOOKS=1 pnpm install --frozen-lockfile && pnpm build)
(cd "$lab/control" && bash "$lab/analysis/architecture/verdicts.sh" "$lab/before")
SKIP_SIMPLE_GIT_HOOKS=1 pnpm install --frozen-lockfile
```

## Состояние на main

База `219ac2d3c560f8e768cada9262455506baf9ded0`. См. `core/tree/walk-tree.ts:42`, `core/tree/walk-tree.ts:48` и `core/tree/walk-tree.ts:60`. Потребители обхода — `core/tree/index-tree.ts:67` и `core/hints/analyze-scopes.ts:385`. Сначала проверь, сохранилось ли это в текущем main.

## Что сделать

1. При согласии `enter` на спуск иди с конца `visitorKeys`, а внутри массива детей с последнего индекса. Для скалярного поля сохраняй `index: null`. Каждый подходящий узел направляй на стек один раз с исходным parent, key и индексом в AST.
2. Оставь проверку узла, поддержку пустых и разреженных массивов, отсутствие рекурсии и отсечение поддерева при `false`. Не меняй порядок вызова посетителей или порядок присвоения id.
3. Добавь тест с несколькими ключами и вложенными массивами, ранним отсечением и сравни полную последовательность посещений. Для глубокого дерева проверь отсутствие переполнения стека.

## Как проверить

Выполни дополнительно `pnpm exec vitest run test/core/tree test/core/hints`. Микротест сопоставляет типы, диапазоны, родительское начало, ключ и индекс в двух режимах обхода, в том числе с пропуском BlockStatement. Проверь, что искусственная перестановка ключей в стеке ломает тест.

```bash
pnpm build
cd "$lab/control"
python3 "$scripts/run.py" "$lab/list" base=. walk="$root" --rounds 6 --tasks core,dense
node --expose-gc "$scripts/phase.mjs" base=. walk="$root" > "$lab/phase.jsonl"
python3 "$scripts/table.py" "$lab/phase.jsonl"
cd "$root"
bash "$lab/analysis/architecture/verdicts.sh" "$lab/after"
for runner in node-test jest mocha vitest; do
  node "$lab/analysis/tools/compare-verdicts.mjs" "$lab/before/$runner.json" "$lab/after/$runner.json" --strict
done
pnpm test
```

Запускай замеры без параллельной нагрузки. Учитывай медиану и полный диапазон wall, CPU и пикового RSS. Проверка CLI сопоставляет stdout и stderr побайтно через SHA-256 и требует exit 0. Строгое сравнение включает полный id, статус, `killedIn`, причину и убивший тест.

## Риски и границы

Порядок чтения свойств узла меняется. Если поддерживаемый источник дерева использует геттеры с эффектами, сохрани порядок чтения и повторно измерь вариант без копии массива. Не распространяй результат микрозамера на полный run. Не усложняй представление NodeSlot ради малой разницы.

## Связанные промпты

[PERF-05](PERF-05.md) меняет только вычисление id и не требуется для проверки обхода.

## Критерий готовности

В повторе микротест быстрее минимум на 20%, на шести и более запусках каждой команды list нет устойчивого ухудшения wall, CPU или пика RSS более 3%. Последовательности и выходы совпадают. При нарушении условий оставь только отрицательный результат. Требуются ноль расхождений вердиктов и зелёный `pnpm test` целиком, включая 100% покрытия по правилам проекта.

## Ограничения

TypeScript, ESM, одна функция на файл, JSDoc, `let`, зеркальные пути в `test/`, строгий ESLint, knip, cspell. Сайт меняется отдельно в mootantjs/website. Не правь changelog вручную. Не создавай коммитов, веток и PR. Предложи Conventional Commit с `!` для breaking change.
